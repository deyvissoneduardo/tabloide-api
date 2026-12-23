import { Logger } from '@nestjs/common';
import { Op, UniqueConstraintError } from 'sequelize';
import type { Sequelize } from 'sequelize-typescript';
import { sequelizeFake, transacaoFake } from '../../../../test/helpers/transacao-fake';
import type { ClockService } from '../../../common/clock/clock.service';
import { CodigoErro } from '../../../common/errors/codigos-erro';
import { naoEncontrado } from '../../../common/errors/errors';
import type { AppConfig } from '../../../config/app.config';
import type { FiliaisService } from '../../filiais/services/filiais.service';
import type { FuncionalidadesService } from '../../lojistas/services/funcionalidades.service';
import type { VigenciaService } from '../../vigencia/services/vigencia.service';
import type { LinkItem } from '../models/link-item.model';
import { GerenciarLinksService } from '../services/gerenciar-links.service';
import { LinksService, MAX_TENTATIVAS_CODIGO_LINK } from '../services/links.service';

const CONFIG = { publicBaseUrl: 'https://tabloide.app' } as AppConfig;
const FILIAL = { id: 'f1', tenantId: 't1', nome: 'Centro', codigoPublico: 'k7Qm2xPa', qrcodeAtivo: true };
const linkDeProduto = (dados: object = {}) => ({
  codigo: 'w4Tn9cHb',
  produtoId: 'p1',
  categoriaId: null,
  ativo: true,
  acessos: 37,
  ...dados,
});
const colisao = (constraint: string) =>
  new UniqueConstraintError({ parent: Object.assign(new Error('x'), { constraint, sql: '' }) as never });

describe('Funcionalidade: serviços de link', () => {
  const model = { findOne: jest.fn(), findAll: jest.fn(), update: jest.fn() };
  const filiais = { obter: jest.fn(), definirQrCodeAtivo: jest.fn() };
  const funcionalidades = { obter: jest.fn() };
  const gerador = { gerar: jest.fn() };
  let t: ReturnType<typeof transacaoFake>;
  let sequelize: ReturnType<typeof sequelizeFake> & { query: jest.Mock };
  let links: LinksService;
  let gerenciar: GerenciarLinksService;
  const liberar = (linkProduto: boolean, linkCategoria: boolean) =>
    funcionalidades.obter.mockResolvedValue({ linkProduto, linkCategoria });

  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    t = transacaoFake();
    sequelize = { ...sequelizeFake(t), query: jest.fn().mockResolvedValue([]) };
    filiais.obter.mockResolvedValue(FILIAL);
    gerador.gerar.mockReturnValue('w4Tn9cHb');
    liberar(true, true);
    links = new LinksService(
      model as unknown as typeof LinkItem,
      sequelize as unknown as Sequelize,
      gerador,
      filiais as unknown as FiliaisService,
      funcionalidades as unknown as FuncionalidadesService,
      { agora: () => new Date('2026-12-22T12:00:00Z') } as ClockService,
      CONFIG,
    );
    gerenciar = new GerenciarLinksService(
      model as unknown as typeof LinkItem,
      sequelize as unknown as Sequelize,
      filiais as unknown as FiliaisService,
      funcionalidades as unknown as FuncionalidadesService,
      { hojeDaFilial: () => '2026-12-22' } as unknown as VigenciaService,
      CONFIG,
    );
  });
  afterEach(() => jest.restoreAllMocks());

  describe('Funcionalidade: ligar e desligar pelo cadastro (RN73)', () => {
    it.each([
      ['PRODUTO' as const, 'produto_id'],
      ['CATEGORIA' as const, 'categoria_id'],
    ])('Dado %s, então o INSERT resolve a corrida pelo UNIQUE de %s', async (tipo, coluna) => {
      await links.definir('t1', { tipo, id: 'x1', filialId: 'f1' }, true, t);
      const [sql, opcoes] = sequelize.query.mock.calls[0];
      expect(sql).toContain(`ON CONFLICT (${coluna})`);
      expect(sql).not.toMatch(/SET[^;]*codigo/);
      expect(opcoes.replacements).toMatchObject({ tenantId: 't1', filialId: 'f1', itemId: 'x1' });
      expect(sequelize.transaction.mock.calls[0]![0]).toEqual({ transaction: t });
    });

    it('Dado o código repetido, então tenta outro', async () => {
      sequelize.query.mockRejectedValueOnce(colisao('links_itens_pkey'));
      await links.definir('t1', { tipo: 'PRODUTO', id: 'p1', filialId: 'f1' }, true, t);
      expect(gerador.gerar).toHaveBeenCalledTimes(2);
    });

    it('Dado colisões sem fim, então erro interno; outro erro sobe na hora', async () => {
      const item = { tipo: 'PRODUTO' as const, id: 'p1', filialId: 'f1' };
      sequelize.query.mockRejectedValue(colisao('links_itens_pkey'));
      await expect(links.definir('t1', item, true, t)).rejects.toThrow('código de link único');
      expect(gerador.gerar).toHaveBeenCalledTimes(MAX_TENTATIVAS_CODIGO_LINK);

      for (const erro of [colisao('outra_uk'), new Error('conexão')]) {
        gerador.gerar.mockClear();
        sequelize.query.mockRejectedValue(erro);
        await expect(links.definir('t1', item, true, t)).rejects.toBe(erro);
        expect(gerador.gerar).toHaveBeenCalledTimes(1);
      }
    });

    it('Dado desligar, então só atualiza o link do item no tenant', async () => {
      await links.definir('t1', { tipo: 'CATEGORIA', id: 'c1', filialId: 'f1' }, false, t);
      expect(model.update).toHaveBeenCalledWith(
        { ativo: false },
        { where: { tenantId: 't1', categoriaId: 'c1', ativo: true }, transaction: t },
      );
      expect(sequelize.query).not.toHaveBeenCalled();
    });

    it('E exigirLiberacao confere a chave do tipo (RN72)', async () => {
      liberar(true, false);
      await expect(links.exigirLiberacao('t1', 'PRODUTO')).resolves.toBeUndefined();
      await expect(links.exigirLiberacao('t1', 'CATEGORIA')).rejects.toMatchObject({
        codigo: CodigoErro.FUNCIONALIDADE_NAO_LIBERADA,
      });
    });
  });

  describe('Funcionalidade: ler links', () => {
    it('Então porItens devolve o link ligado por item, com a URL da filial', async () => {
      model.findAll.mockResolvedValue([linkDeProduto()]);
      const mapa = await links.porItens('t1', FILIAL, 'PRODUTO', ['p1', 'p2']);
      expect([...mapa]).toEqual([
        ['p1', { codigo: 'w4Tn9cHb', url: 'https://tabloide.app/f/k7Qm2xPa/w4Tn9cHb', acessos: 37 }],
      ]);
      expect(model.findAll.mock.calls[0][0].where).toEqual({
        tenantId: 't1',
        produtoId: ['p1', 'p2'],
        ativo: true,
      });
    });

    it('E lista vazia ou sem liberação não consulta os links', async () => {
      expect((await links.porItens('t1', FILIAL, 'PRODUTO', [])).size).toBe(0);
      expect(funcionalidades.obter).not.toHaveBeenCalled();
      liberar(false, true);
      expect((await links.porItens('t1', FILIAL, 'PRODUTO', ['p1'])).size).toBe(0);
      expect(model.findAll).not.toHaveBeenCalled();
    });

    it('E obterAtivo exige filial, tenant e ligado, e diz o tipo', async () => {
      model.findOne.mockResolvedValue(linkDeProduto({ produtoId: null, categoriaId: 'c1' }));
      expect(await links.obterAtivo('t1', 'f1', 'w4Tn9cHb')).toEqual({
        codigo: 'w4Tn9cHb',
        tipo: 'CATEGORIA',
        itemId: 'c1',
      });
      expect(model.findOne.mock.calls[0][0].where).toEqual({
        codigo: 'w4Tn9cHb',
        tenantId: 't1',
        filialId: 'f1',
        ativo: true,
      });
    });

    it('E obterParaImprimir dá 404 sem link ligado e 403 sem a liberação', async () => {
      model.findOne.mockResolvedValue(null);
      await expect(links.obterParaImprimir('t1', 'f1', 'w4Tn9cHb')).rejects.toMatchObject({
        codigo: CodigoErro.RECURSO_NAO_ENCONTRADO,
      });
      model.findOne.mockResolvedValue(linkDeProduto());
      expect((await links.obterParaImprimir('t1', 'f1', 'w4Tn9cHb')).url).toBe(
        'https://tabloide.app/f/k7Qm2xPa/w4Tn9cHb',
      );
      liberar(false, true);
      await expect(links.obterParaImprimir('t1', 'f1', 'w4Tn9cHb')).rejects.toMatchObject({
        codigo: CodigoErro.FUNCIONALIDADE_NAO_LIBERADA,
      });
    });
  });

  describe('Funcionalidade: gerenciar QR Codes (RN79–RN83)', () => {
    const LINHA = {
      codigo: 'w4Tn9cHb',
      tipo: 'PRODUTO',
      nome: 'Café',
      situacao: 'VENCIDO',
      ativo: false,
      acessos: 37,
    };

    it('Dado nenhuma liberação, então 403 nas quatro operações; filial alheia, 404 antes', async () => {
      liberar(false, false);
      const operacoes = [
        () => gerenciar.listar('t1', 'f1', { pagina: 1, porPagina: 50 }),
        () => gerenciar.alterarItem('t1', 'f1', 'w4Tn9cHb', true),
        () => gerenciar.alterarFilial('t1', 'f1', false),
        () => gerenciar.alterarTodos('t1', 'f1', false),
      ];
      for (const operacao of operacoes)
        await expect(operacao()).rejects.toMatchObject({ codigo: CodigoErro.FUNCIONALIDADE_NAO_LIBERADA });
      filiais.obter.mockRejectedValue(naoEncontrado());
      for (const operacao of operacoes)
        await expect(operacao()).rejects.toMatchObject({ codigo: CodigoErro.RECURSO_NAO_ENCONTRADO });
      expect(sequelize.transaction).not.toHaveBeenCalled();
    });

    it('Dado a lista, então filial fora do total, busca normalizada e tenant nas três tabelas', async () => {
      liberar(true, false);
      sequelize.query.mockResolvedValueOnce([LINHA]).mockResolvedValueOnce([{ total: 51 }]);
      const r = await gerenciar.listar('t1', 'f1', { pagina: 2, porPagina: 50, busca: 'CAFÉ 5%' });
      expect(r).toEqual({
        filial: { nome: 'Centro', url: 'https://tabloide.app/f/k7Qm2xPa', ativo: true },
        itens: [{ ...LINHA, url: 'https://tabloide.app/f/k7Qm2xPa/w4Tn9cHb' }],
        total: 51,
        pagina: 2,
        porPagina: 50,
      });
      const [sql, { replacements }] = sequelize.query.mock.calls[0];
      for (const trecho of ['p.tenant_id = :tenantId', 'c.tenant_id = :tenantId', 'k.tenant_id = :tenantId'])
        expect(sql).toContain(trecho);
      expect(replacements).toMatchObject({
        linkProduto: true,
        linkCategoria: false,
        busca: '%cafe 5\\%%',
        limite: 50,
        deslocamento: 50,
        hoje: '2026-12-22',
      });
    });

    it('Dado um item, então muda só o link; repetir o valor não grava', async () => {
      model.findOne.mockResolvedValue(linkDeProduto({ ativo: true }));
      sequelize.query.mockResolvedValue([LINHA]);
      expect((await gerenciar.alterarItem('t1', 'f1', 'w4Tn9cHb', false)).ativo).toBe(false);
      expect(model.update).toHaveBeenCalledWith(
        { ativo: false },
        { where: { codigo: 'w4Tn9cHb', tenantId: 't1', filialId: 'f1' } },
      );
      model.update.mockClear();
      await gerenciar.alterarItem('t1', 'f1', 'w4Tn9cHb', true);
      expect(model.update).not.toHaveBeenCalled();
    });

    it('Dado item inexistente, de tipo não liberado ou que sumiu, então 404, 403 e 404', async () => {
      model.findOne.mockResolvedValue(null);
      const alterar = () => gerenciar.alterarItem('t1', 'f1', 'w4Tn9cHb', true);
      await expect(alterar()).rejects.toMatchObject({ codigo: CodigoErro.RECURSO_NAO_ENCONTRADO });
      model.findOne.mockResolvedValue(linkDeProduto());
      await expect(alterar()).rejects.toMatchObject({ codigo: CodigoErro.RECURSO_NAO_ENCONTRADO });
      liberar(false, true);
      await expect(alterar()).rejects.toMatchObject({ codigo: CodigoErro.FUNCIONALIDADE_NAO_LIBERADA });
    });

    it('Dado a filial, então desliga na transação e devolve o estado novo', async () => {
      filiais.definirQrCodeAtivo.mockResolvedValue(true);
      expect(await gerenciar.alterarFilial('t1', 'f1', false)).toEqual({
        nome: 'Centro',
        url: 'https://tabloide.app/f/k7Qm2xPa',
        ativo: false,
      });
      expect(filiais.definirQrCodeAtivo).toHaveBeenCalledWith('t1', 'f1', false, t);
    });

    it.each([
      [true, true, 12, 13, 2],
      [true, false, 3, 4, 1],
      [false, true, 0, 1, 1],
    ])(
      'Dado o lote com produto %s e categoria %s, então trava a filial antes e ignora o tipo não liberado',
      async (produto, categoria, mudaram, alterados, tipos) => {
        liberar(produto, categoria);
        filiais.definirQrCodeAtivo.mockResolvedValue(true);
        model.update.mockResolvedValue([mudaram]);
        expect(await gerenciar.alterarTodos('t1', 'f1', false)).toEqual({ alterados });
        const { where, transaction } = model.update.mock.calls[0][1];
        expect(where).toMatchObject({ tenantId: 't1', filialId: 'f1', ativo: true });
        expect(where[Op.or]).toHaveLength(tipos);
        expect(transaction).toBe(t);
        expect(filiais.definirQrCodeAtivo.mock.invocationCallOrder[0]!).toBeLessThan(
          model.update.mock.invocationCallOrder[0]!,
        );
      },
    );

    it('E o lote sem mudança na filial conta só os links', async () => {
      filiais.definirQrCodeAtivo.mockResolvedValue(false);
      model.update.mockResolvedValue([2]);
      expect(await gerenciar.alterarTodos('t1', 'f1', true)).toEqual({ alterados: 2 });
    });
  });
});
