import { Injectable, Module, type OnModuleInit } from '@nestjs/common';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import type { Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { v7 as uuidv7 } from 'uuid';
import { TenantScopeViolationError } from '../../src/database/tenant-scope.hooks';
import type { ExclusaoEmCascataFilial } from '../../src/modules/filiais/cascata/exclusao-em-cascata-filial';
import { ExclusaoEmCascataFilialRegistry } from '../../src/modules/filiais/cascata/exclusao-em-cascata-filial.registry';
import { FiliaisModule } from '../../src/modules/filiais/filiais.module';
import { FilialEndereco } from '../../src/modules/filiais/models/filial-endereco.model';
import { Filial } from '../../src/modules/filiais/models/filial.model';
import { StatusLojista } from '../../src/modules/lojistas/models/status-lojista';
import { umEndereco, umEnderecoDto } from '../factories/endereco-filial.factory';
import { criarFilial } from '../factories/filial.factory';
import { definirStatus, umLojista, type LojistaCriado } from '../factories/lojista.factory';
import { criarApp, PUBLIC_BASE_URL, type AppDeTeste } from '../helpers/app-de-teste';
import { encerrarBanco, iniciarBanco, limparBanco, type BancoDeTeste } from '../helpers/banco-de-teste';

/** Handler de cascata de teste sobre a tabela itens_teste, como os das Fases 3 e 4. */
@Injectable()
class ItensTesteCascata implements ExclusaoEmCascataFilial {
  readonly nome = 'itens_teste';
  readonly ordem = 10;
  constructor(private readonly sequelize: Sequelize) {}

  async excluirPorFilial(
    tenantId: string,
    filialId: string,
    opts: { transaction: Transaction },
  ): Promise<number> {
    const [, afetadas] = await this.sequelize.query(
      'UPDATE itens_teste SET excluido = true WHERE tenant_id = :tenantId AND filial_id = :filialId',
      { replacements: { tenantId, filialId }, transaction: opts.transaction },
    );
    return afetadas as unknown as number;
  }
}

/** Falha sob demanda, depois do handler de itens_teste, para provar o rollback. */
@Injectable()
class FalhaControlada implements ExclusaoEmCascataFilial {
  readonly nome = 'falha_controlada';
  readonly ordem = 20;
  ativa = false;

  async excluirPorFilial(): Promise<number> {
    if (this.ativa) throw new Error('falha controlada na cascata');
    return 0;
  }
}

@Module({ imports: [FiliaisModule], providers: [ItensTesteCascata, FalhaControlada] })
class CascataDeTesteModule implements OnModuleInit {
  constructor(
    private readonly registry: ExclusaoEmCascataFilialRegistry,
    private readonly itens: ItensTesteCascata,
    private readonly falha: FalhaControlada,
  ) {}

  onModuleInit(): void {
    this.registry.registrar(this.itens);
    this.registry.registrar(this.falha);
  }
}

describe('Funcionalidade: Filiais no banco real', () => {
  let banco: BancoDeTeste;
  let app: AppDeTeste;
  let lojista: LojistaCriado;
  const sql = (q: string, replacements?: Record<string, unknown>) =>
    banco.sequelize.query(q, { replacements });
  const auth = () => ({ Authorization: `Bearer ${lojista.token}` });

  beforeAll(async () => {
    banco = await iniciarBanco();
    // o banco de testes é persistente: a tabela pode ter ficado de uma rodada anterior
    await sql('DROP TABLE IF EXISTS itens_teste');
    await sql(
      'CREATE TABLE itens_teste (id serial PRIMARY KEY, tenant_id uuid, filial_id uuid, excluido boolean DEFAULT false)',
    );
    app = await criarApp(banco.url, {}, [CascataDeTesteModule]);
  });
  beforeEach(async () => {
    lojista = await umLojista().comStatus(StatusLojista.ATIVO).criar(app, banco.sequelize);
  });
  afterEach(async () => {
    app.app.get(FalhaControlada).ativa = false;
    await sql('TRUNCATE itens_teste');
    await limparBanco(banco);
  });
  afterAll(async () => {
    await app?.fechar();
    await encerrarBanco(banco);
  });

  const inserirFilialSql = (campos: Record<string, unknown>) =>
    sql(
      `INSERT INTO filiais (id, tenant_id, nome, codigo_publico, deleted_at)
       VALUES (:id, :tenantId, :nome, :codigo, :deletedAt)`,
      // v7: o ParseUuidOu404Pipe das rotas recusa outras versões
      { id: uuidv7(), tenantId: lojista.id, nome: 'Loja', codigo: 'k7Qm2xPa', deletedAt: null, ...campos },
    );

  describe('Cenário: código público único entre filiais excluídas (D1)', () => {
    it('Então o banco recusa repetir o código de uma filial excluída', async () => {
      await inserirFilialSql({ deletedAt: new Date() });
      await expect(inserirFilialSql({})).rejects.toMatchObject({
        parent: { code: '23505', constraint: 'filiais_codigo_publico_uk' },
      });
    });
  });

  describe('Cenário: formato do código no banco', () => {
    it('Então "0OIl1abc" é recusado', () =>
      expect(inserirFilialSql({ codigo: '0OIl1abc' })).rejects.toMatchObject({
        parent: { constraint: 'filiais_codigo_publico_formato_ck' },
      }));
  });

  describe('Cenário: nome vazio no banco', () => {
    it('Então "   " é recusado', () =>
      expect(inserirFilialSql({ nome: '   ' })).rejects.toMatchObject({
        parent: { constraint: 'filiais_nome_nao_vazio_ck' },
      }));
  });

  describe.each([
    ['cep com hífen', { cep: '01310-10' }, 'filial_enderecos_cep_formato_ck'],
    ['cep com letras', { cep: '0131010A' }, 'filial_enderecos_cep_formato_ck'],
    ['logradouro só de espaços', { logradouro: '   ' }, 'filial_enderecos_campos_nao_vazios_ck'],
    ['número vazio', { numero: '' }, 'filial_enderecos_campos_nao_vazios_ck'],
    ['bairro só de espaços', { bairro: ' ' }, 'filial_enderecos_campos_nao_vazios_ck'],
    ['cidade vazia', { cidade: '' }, 'filial_enderecos_campos_nao_vazios_ck'],
    ['uf só de espaços', { uf: '  ' }, 'filial_enderecos_campos_nao_vazios_ck'],
  ])('Cenário: endereço com %s no banco', (_nome, campos, constraint) => {
    it(`Então ${constraint} recusa`, async () => {
      const filial = await criarFilial(app, lojista.token);
      await expect(
        sql(
          `INSERT INTO filial_enderecos (filial_id, tenant_id, cep, logradouro, numero, bairro, cidade, uf)
           VALUES (:filialId, :tenantId, :cep, :logradouro, :numero, :bairro, :cidade, :uf)`,
          { tenantId: lojista.id, ...umEndereco(), filialId: filial.id, ...campos },
        ),
      ).rejects.toMatchObject({ parent: { constraint } });
    });
  });

  describe('Cenário: endereço de filial inexistente no banco', () => {
    it('Então a FK recusa', () =>
      expect(
        sql(
          `INSERT INTO filial_enderecos (filial_id, tenant_id, cep, logradouro, numero, bairro, cidade, uf)
           VALUES (gen_random_uuid(), :tenantId, :cep, :logradouro, :numero, :bairro, :cidade, :uf)`,
          { tenantId: lojista.id, ...umEndereco() },
        ),
      ).rejects.toMatchObject({ parent: { code: '23503' } }));
  });

  describe('Cenário: fuso padrão no banco', () => {
    it('Então fuso_horario é America/Sao_Paulo', async () => {
      await inserirFilialSql({});
      const [[linha]] = (await sql('SELECT fuso_horario FROM filiais')) as [
        { fuso_horario: string }[],
        unknown,
      ];
      expect(linha!.fuso_horario).toBe('America/Sao_Paulo');
    });
  });

  describe('Cenário: ordenação pt-BR (D11)', () => {
    it('Então "Água Fria", "avenida", "Centro", "Zona Sul"', async () => {
      for (const nome of ['Zona Sul', 'Água Fria', 'avenida', 'Centro'])
        await criarFilial(app, lojista.token, { nome });
      const resposta = await app.http().get('/v1/painel/filiais').set(auth()).expect(200);
      expect(resposta.body.itens.map((f: { nome: string }) => f.nome)).toEqual([
        'Água Fria',
        'avenida',
        'Centro',
        'Zona Sul',
      ]);
    });
  });

  describe('Cenário: fluxo HTTP completo', () => {
    it('Então criar, listar, detalhar, editar fuso e excluir respondem como esperado', async () => {
      const filial = await criarFilial(app, lojista.token, { fusoHorario: 'america/belem' });
      expect(filial).toMatchObject({
        fusoHorario: 'America/Belem',
        urlPublica: `${PUBLIC_BASE_URL}/f/${filial.codigoPublico}`,
        endereco: umEndereco(),
      });

      const lista = await app.http().get('/v1/painel/filiais').set(auth()).expect(200);
      expect(lista.body).toMatchObject({ total: 1, pagina: 1, porPagina: 50 });
      expect(lista.body.itens[0].endereco).toEqual(umEndereco());
      const detalhe = await app.http().get(`/v1/painel/filiais/${filial.id}`).set(auth()).expect(200);
      expect(detalhe.body.endereco).toEqual(umEndereco());
      const editada = await app
        .http()
        .patch(`/v1/painel/filiais/${filial.id}`)
        .set(auth())
        .send({ fusoHorario: 'America/Manaus' })
        .expect(200);
      expect(editada.body.fusoHorario).toBe('America/Manaus');
      expect(editada.body.endereco).toEqual(umEndereco());
      await app.http().delete(`/v1/painel/filiais/${filial.id}`).set(auth()).expect(204);
      await app.http().get(`/v1/painel/filiais/${filial.id}`).set(auth()).expect(404);

      const [[linha]] = (await sql('SELECT deleted_at FROM filiais WHERE id = :id', { id: filial.id })) as [
        { deleted_at: Date | null }[],
        unknown,
      ];
      expect(linha!.deleted_at).not.toBeNull();

      const [auditoria] = await sql(
        `SELECT campo, valor_anterior, valor_novo FROM auditoria_alteracoes
         WHERE entidade = 'FILIAL' AND entidade_id = :id ORDER BY alterado_em, valor_anterior NULLS FIRST`,
        { id: filial.id },
      );
      expect(auditoria).toEqual([
        { campo: 'fusoHorario', valor_anterior: null, valor_novo: 'America/Belem' },
        { campo: 'fusoHorario', valor_anterior: 'America/Belem', valor_novo: 'America/Manaus' },
      ]);
    });
  });

  describe('Funcionalidade: "mostrar só o panfleto" por filial (RN44)', () => {
    it('Então a filial nasce desligada; PATCH liga só ela e GET, lista e banco confirmam', async () => {
      const filial = await criarFilial(app, lojista.token, { nome: 'Centro' });
      const outra = await criarFilial(app, lojista.token, { nome: 'Bairro' });
      expect(filial).toMatchObject({ sePanfleto: false });

      const editada = await app
        .http()
        .patch(`/v1/painel/filiais/${filial.id}`)
        .set(auth())
        .send({ sePanfleto: true })
        .expect(200);
      expect(editada.body).toMatchObject({ sePanfleto: true, nome: 'Centro', endereco: umEndereco() });

      const detalhe = await app.http().get(`/v1/painel/filiais/${filial.id}`).set(auth()).expect(200);
      expect(detalhe.body.sePanfleto).toBe(true);
      const lista = await app.http().get('/v1/painel/filiais').set(auth()).expect(200);
      expect(
        Object.fromEntries(
          (lista.body.itens as Array<{ id: string; sePanfleto: boolean }>).map((f) => [f.id, f.sePanfleto]),
        ),
      ).toEqual({ [filial.id]: true, [outra.id]: false });
    });

    it('E POST com sePanfleto true cria a filial ligada', async () => {
      const filial = await criarFilial(app, lojista.token, { sePanfleto: true });
      expect(filial).toMatchObject({ sePanfleto: true });
    });

    it('E PATCH com sePanfleto null dá 400 sem mudar a filial', async () => {
      const filial = await criarFilial(app, lojista.token);
      const r = await app
        .http()
        .patch(`/v1/painel/filiais/${filial.id}`)
        .set(auth())
        .send({ sePanfleto: null })
        .expect(400);
      expect(r.body.erro.codigo).toBe('VALIDACAO_INVALIDA');
      const detalhe = await app.http().get(`/v1/painel/filiais/${filial.id}`).set(auth()).expect(200);
      expect(detalhe.body.sePanfleto).toBe(false);
    });
  });

  describe('Cenário: fuso inválido pela API', () => {
    it('Então 422 FUSO_HORARIO_INVALIDO com o campo', async () => {
      const resposta = await app
        .http()
        .post('/v1/painel/filiais')
        .set(auth())
        .send({ nome: 'C', endereco: umEnderecoDto(), fusoHorario: 'Marte/Olympus' });
      expect(resposta.status).toBe(422);
      expect(resposta.body.erro).toMatchObject({
        codigo: 'FUSO_HORARIO_INVALIDO',
        detalhes: { campo: 'fusoHorario' },
      });
    });
  });

  describe('Cenário: cascata bem-sucedida', () => {
    it('Então só os itens da filial excluída são marcados', async () => {
      const alvo = await criarFilial(app, lojista.token, { nome: 'Alvo' });
      const outra = await criarFilial(app, lojista.token, { nome: 'Outra' });
      await sql(
        `INSERT INTO itens_teste (tenant_id, filial_id) VALUES (:t, :alvo), (:t, :alvo), (:t, :outra)`,
        { t: lojista.id, alvo: alvo.id, outra: outra.id },
      );
      await app.http().delete(`/v1/painel/filiais/${alvo.id}`).set(auth()).expect(204);
      const [linhas] = await sql('SELECT filial_id, excluido FROM itens_teste ORDER BY id');
      expect(linhas).toEqual([
        { filial_id: alvo.id, excluido: true },
        { filial_id: alvo.id, excluido: true },
        { filial_id: outra.id, excluido: false },
      ]);
    });
  });

  describe('Cenário: cascata usa a mesma transação e faz rollback', () => {
    it('Então 500 e nem a filial nem os itens foram excluídos', async () => {
      const alvo = await criarFilial(app, lojista.token);
      await sql('INSERT INTO itens_teste (tenant_id, filial_id) VALUES (:t, :f)', {
        t: lojista.id,
        f: alvo.id,
      });
      app.app.get(FalhaControlada).ativa = true;

      const resposta = await app.http().delete(`/v1/painel/filiais/${alvo.id}`).set(auth());
      expect(resposta.status).toBe(500);
      expect(resposta.body.erro.codigo).toBe('ERRO_INTERNO');

      await app.http().get(`/v1/painel/filiais/${alvo.id}`).set(auth()).expect(200);
      const [linhas] = await sql('SELECT excluido FROM itens_teste');
      expect(linhas).toEqual([{ excluido: false }]);

      const [logs] = await sql('SELECT request_id, metodo, rota, mensagem, stack FROM logs_erro');
      expect(logs).toEqual([
        {
          request_id: resposta.headers['x-request-id'],
          metodo: 'DELETE',
          rota: `/v1/painel/filiais/${alvo.id}`,
          mensagem: expect.any(String),
          stack: expect.any(String),
        },
      ]);
    });
  });

  describe('Cenário: lojista desativado não escreve', () => {
    it('Então POST, PATCH e DELETE dão 403 e GET lista e QR Code dão 200', async () => {
      const filial = await criarFilial(app, lojista.token);
      await definirStatus(banco.sequelize, lojista.id, StatusLojista.DESATIVADO);

      for (const req of [
        () =>
          app.http().post('/v1/painel/filiais').set(auth()).send({ nome: 'X', endereco: umEnderecoDto() }),
        () => app.http().patch(`/v1/painel/filiais/${filial.id}`).set(auth()).send({ nome: 'X' }),
        () => app.http().delete(`/v1/painel/filiais/${filial.id}`).set(auth()),
      ]) {
        const resposta = await req();
        expect(resposta.status).toBe(403);
        expect(resposta.body.erro.codigo).toBe('LOJISTA_DESATIVADO');
      }
      await app.http().get('/v1/painel/filiais').set(auth()).expect(200);
      await app.http().get(`/v1/painel/filiais/${filial.id}/qrcode`).set(auth()).expect(200);
    });
  });

  describe('Cenário: lojista aguardando ativação escreve normalmente', () => {
    it('Então 201', async () => {
      const novo = await umLojista().criar(app, banco.sequelize);
      await criarFilial(app, novo.token);
    });
  });

  describe('Cenário: QR Code decodificável', () => {
    it('Então o PNG decodifica para a URL pública da filial', async () => {
      const filial = await criarFilial(app, lojista.token);
      const resposta = await app
        .http()
        .get(`/v1/painel/filiais/${filial.id}/qrcode?formato=png`)
        .set(auth())
        .buffer(true)
        .parse((res, feito) => {
          const partes: Buffer[] = [];
          res.on('data', (p: Buffer) => partes.push(p));
          res.on('end', () => feito(null, Buffer.concat(partes)));
        })
        .expect(200);
      const png = PNG.sync.read(resposta.body as Buffer);
      expect(jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data).toBe(
        `${PUBLIC_BASE_URL}/f/${filial.codigoPublico}`,
      );

      const etag = resposta.headers.etag as string;
      await app
        .http()
        .get(`/v1/painel/filiais/${filial.id}/qrcode?formato=png`)
        .set(auth())
        .set('If-None-Match', etag)
        .expect(304);
    });
  });

  describe('Cenário: trava de tenant no ORM', () => {
    it.each([Filial.name, FilialEndereco.name])(
      'Então %s.findAll() sem tenantId lança TenantScopeViolationError',
      async (modelo) => {
        await expect(app.app.get(Sequelize).model(modelo).findAll()).rejects.toBeInstanceOf(
          TenantScopeViolationError,
        );
      },
    );
  });

  describe('Cenário: PATCH substitui o endereço inteiro', () => {
    it('Então o banco fica só com o endereço novo, CEP em dígitos e complemento limpo', async () => {
      const filial = await criarFilial(app, lojista.token, {
        endereco: umEnderecoDto({ complemento: 'Loja 2' }),
      });
      expect(filial.endereco).toEqual(umEndereco({ complemento: 'Loja 2' }));

      const novo = umEnderecoDto({ cep: '20040-020', logradouro: 'Av. Rio Branco', numero: '1', uf: 'RJ' });
      const resposta = await app
        .http()
        .patch(`/v1/painel/filiais/${filial.id}`)
        .set(auth())
        .send({ endereco: novo })
        .expect(200);
      const esperado = umEndereco({ cep: '20040020', logradouro: 'Av. Rio Branco', numero: '1', uf: 'RJ' });
      expect(resposta.body.endereco).toEqual(esperado);

      const [linhas] = await sql(
        `SELECT cep, logradouro, numero, complemento, bairro, cidade, uf, tenant_id
         FROM filial_enderecos WHERE filial_id = :id`,
        { id: filial.id },
      );
      expect(linhas).toEqual([{ ...esperado, tenant_id: lojista.id }]);
    });
  });

  describe('Cenário: filial anterior ao endereço estruturado', () => {
    it('Então GET e listagem devolvem endereco null, e o PATCH cria o endereço', async () => {
      await inserirFilialSql({});
      const lista = await app.http().get('/v1/painel/filiais').set(auth()).expect(200);
      const [semEndereco] = lista.body.itens;
      expect(semEndereco.endereco).toBeNull();

      const detalhe = await app.http().get(`/v1/painel/filiais/${semEndereco.id}`).set(auth()).expect(200);
      expect(detalhe.body.endereco).toBeNull();

      const editada = await app
        .http()
        .patch(`/v1/painel/filiais/${semEndereco.id}`)
        .set(auth())
        .send({ endereco: umEnderecoDto() })
        .expect(200);
      expect(editada.body.endereco).toEqual(umEndereco());
      const relida = await app.http().get(`/v1/painel/filiais/${semEndereco.id}`).set(auth()).expect(200);
      expect(relida.body.endereco).toEqual(umEndereco());
    });
  });

  describe('Cenário: endereço inválido não cria a filial', () => {
    it('Então 400 com detalhe em endereco.cep e nada gravado', async () => {
      const resposta = await app
        .http()
        .post('/v1/painel/filiais')
        .set(auth())
        .send({ nome: 'C', endereco: umEnderecoDto({ cep: '123' }) });
      expect(resposta.status).toBe(400);
      expect(resposta.body.erro.detalhes.campos['endereco.cep']).toBeDefined();
      const [linhas] = await sql('SELECT id FROM filiais');
      expect(linhas).toEqual([]);
    });
  });

  describe('Funcionalidade: WhatsApp da filial (painel, RN62)', () => {
    const ler = async (id: string) => {
      const [[linha]] = (await sql(
        'SELECT whatsapp, whatsapp_mensagem AS "whatsappMensagem" FROM filiais WHERE id = :id',
        { id },
      )) as [{ whatsapp: string | null; whatsappMensagem: string | null }[], unknown];
      return linha!;
    };
    const editar = (id: string, corpo: object) =>
      app.http().patch(`/v1/painel/filiais/${id}`).set(auth()).send(corpo);

    describe('Cenário: WhatsApp com máscara', () => {
      it('Então é salvo como +55… e volta no detalhe e na listagem; a mensagem nula fica null', async () => {
        const filial = await criarFilial(app, lojista.token, { whatsapp: '(11) 98765-4321' });
        expect(filial).toMatchObject({ whatsapp: '+5511987654321', whatsappMensagem: null });
        expect(await ler(filial.id)).toEqual({ whatsapp: '+5511987654321', whatsappMensagem: null });
        const lista = await app.http().get('/v1/painel/filiais').set(auth()).expect(200);
        expect(lista.body.itens[0]).toMatchObject({ whatsapp: '+5511987654321', whatsappMensagem: null });
      });
    });

    describe('Cenário: filial criada sem WhatsApp', () => {
      it('Então os dois campos vêm null', async () => {
        const filial = await criarFilial(app, lojista.token);
        expect(filial).toMatchObject({ whatsapp: null, whatsappMensagem: null });
      });
    });

    describe('Cenário: número sem DDD', () => {
      it('Então 400 com "Informe um WhatsApp válido com DDD." e nada gravado', async () => {
        const r = await app
          .http()
          .post('/v1/painel/filiais')
          .set(auth())
          .send({ nome: 'C', endereco: umEnderecoDto(), whatsapp: '98765-4321' });
        expect(r.status).toBe(400);
        expect(r.body.erro.detalhes.campos.whatsapp).toEqual(['Informe um WhatsApp válido com DDD.']);
        const [linhas] = await sql('SELECT id FROM filiais');
        expect(linhas).toEqual([]);
      });
    });

    describe('Cenário: mensagem de 501 caracteres', () => {
      it('Então 400 em whatsappMensagem; com 500 é aceita', async () => {
        const filial = await criarFilial(app, lojista.token);
        const r = await editar(filial.id, { whatsappMensagem: 'x'.repeat(501) });
        expect(r.status).toBe(400);
        expect(r.body.erro.detalhes.campos.whatsappMensagem).toEqual([
          'A mensagem do WhatsApp deve ter até 500 caracteres.',
        ]);
        await editar(filial.id, { whatsappMensagem: 'x'.repeat(500) }).expect(200);
        expect((await ler(filial.id)).whatsappMensagem).toHaveLength(500);
      });
    });

    describe('Cenário: PATCH com whatsapp null', () => {
      it('Então o número é removido e a mensagem continua (D3)', async () => {
        const filial = await criarFilial(app, lojista.token, {
          whatsapp: '(11) 98765-4321',
          whatsappMensagem: 'Oi!\nQuero o folheto.',
        });
        const r = await editar(filial.id, { whatsapp: null }).expect(200);
        expect(r.body).toMatchObject({ whatsapp: null, whatsappMensagem: 'Oi!\nQuero o folheto.' });
        expect(await ler(filial.id)).toEqual({ whatsapp: null, whatsappMensagem: 'Oi!\nQuero o folheto.' });
      });
    });

    describe('Cenário: whatsappMensagem só de espaços', () => {
      it('Então é guardado null (texto padrão)', async () => {
        const filial = await criarFilial(app, lojista.token, { whatsappMensagem: 'Minha mensagem' });
        expect((await ler(filial.id)).whatsappMensagem).toBe('Minha mensagem');
        await editar(filial.id, { whatsappMensagem: '   ' }).expect(200);
        expect((await ler(filial.id)).whatsappMensagem).toBeNull();
      });
    });

    describe('Cenário: o CHECK do banco garante o formato que a página pública confia (D1)', () => {
      it('Então um número fora do formato é recusado pelo banco', async () => {
        await expect(inserirFilialSql({})).resolves.toBeDefined();
        await expect(
          sql("UPDATE filiais SET whatsapp = '11987654321' WHERE tenant_id = :t", { t: lojista.id }),
        ).rejects.toMatchObject({ parent: { code: '23514', constraint: 'filiais_whatsapp_formato' } });
      });
    });

    describe('Cenário: auditoria por campo do WhatsApp', () => {
      it('Então criação e edição do número e da mensagem ficam em auditoria_alteracoes, minimizadas', async () => {
        const filial = await criarFilial(app, lojista.token, { whatsapp: '(11) 98765-4321' });
        await editar(filial.id, { whatsapp: null, whatsappMensagem: 'Oi!' }).expect(200);
        const [auditoria] = await sql(
          `SELECT campo, valor_anterior, valor_novo FROM auditoria_alteracoes
           WHERE entidade = 'FILIAL' AND entidade_id = :id AND campo <> 'fusoHorario'
           ORDER BY alterado_em, campo`,
          { id: filial.id },
        );
        // LGPD: o número vai mascarado e a mensagem só como marcador (auditoria é só inserção)
        expect(auditoria).toEqual([
          { campo: 'whatsapp', valor_anterior: null, valor_novo: '+55119****4321' },
          { campo: 'whatsapp', valor_anterior: '+55119****4321', valor_novo: null },
          { campo: 'whatsappMensagem', valor_anterior: null, valor_novo: 'alterada' },
        ]);
        expect(JSON.stringify(auditoria)).not.toContain('987654321');
      });
    });
  });
});
