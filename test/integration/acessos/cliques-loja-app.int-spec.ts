import { Sequelize } from 'sequelize-typescript';
import { MetricasService } from '../../../src/common/observabilidade/metricas.service';
import { StatusLojista } from '../../../src/modules/lojistas/models/status-lojista';
import { PaginaPublicaCache } from '../../../src/modules/publico/services/pagina-publica.cache';
import { lerCliquesLojasApp } from '../../factories/acesso-filial.factory';
import { criarFilial, type FilialCriada } from '../../factories/filial.factory';
import {
  definirConfiguracaoPagina,
  definirFuncionalidades,
  definirStatus,
  umLojista,
  type LojistaCriado,
} from '../../factories/lojista.factory';
import {
  AGORA_FIXO,
  criarApp,
  ipNovo,
  PUBLIC_BASE_URL,
  relogio,
  type AppDeTeste,
} from '../../helpers/app-de-teste';
import { encerrarBanco, iniciarBanco, limparBanco, type BancoDeTeste } from '../../helpers/banco-de-teste';

const CELULAR =
  'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';

/** Relógio padrão: 2026-10-18T12:00Z = 09h de 18/10 em São Paulo. */
describe('Funcionalidade: contagem de cliques nas lojas de aplicativos (RN70)', () => {
  let banco: BancoDeTeste;
  let app: AppDeTeste;
  let lojista: LojistaCriado;
  let filial: FilialCriada;

  const clique = (loja: string, codigo = filial.codigoPublico) =>
    app
      .http()
      .post(`/v1/publico/filiais/${codigo}/cliques-loja-app/${loja}`)
      .set('X-Forwarded-For', ipNovo())
      .set('User-Agent', CELULAR)
      .set('Content-Type', 'text/plain');
  const pagina = (codigo = filial.codigoPublico) =>
    app
      .http()
      .get(`/v1/publico/filiais/${codigo}`)
      .set('X-Forwarded-For', ipNovo())
      .set('User-Agent', CELULAR);
  const linhas = () => lerCliquesLojasApp(banco.sequelize, filial.id);
  const liberar = async (funcionalidades: object) => {
    await definirFuncionalidades(banco.sequelize, lojista.id, funcionalidades);
    app.app.get(PaginaPublicaCache).limpar();
  };

  beforeAll(async () => {
    banco = await iniciarBanco();
    app = await criarApp(banco.url);
  });
  beforeEach(async () => {
    relogio.agora = AGORA_FIXO;
    lojista = await umLojista().comStatus(StatusLojista.ATIVO).criar(app, banco.sequelize);
    filial = await criarFilial(app, lojista.token, { nome: 'Centro' });
    await definirConfiguracaoPagina(banco.sequelize, lojista.id, {
      lojasApp: {
        android: 'https://play.google.com/store/apps/details?id=br.com.loja',
        ios: 'https://apps.apple.com/br/app/loja/id1234567890',
      },
    });
    await liberar({ lojaAndroid: true, lojaIos: true });
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await limparBanco(banco);
  });
  afterAll(async () => {
    await app?.fechar();
    await encerrarBanco(banco);
  });

  describe('Cenário: toque em cada botão', () => {
    it.each([
      ['android', { android: 1, ios: 0 }],
      ['ios', { android: 0, ios: 1 }],
    ])(
      'Dado %s numa hora sem acesso, então 204 sem corpo e conta na coluna certa',
      async (loja, contagem) => {
        const r = await clique(loja).set('Origin', PUBLIC_BASE_URL).send('');
        expect(r.status).toBe(204);
        expect(r.text).toBe('');
        expect(r.headers['cache-control']).toBe('no-store');
        expect(await linhas()).toEqual([{ data: '2026-10-18', hora: 9, quantidade: 0, ...contagem }]);
      },
    );

    it('E cada toque soma na mesma linha do acesso da hora', async () => {
      await pagina().expect(200);
      await clique('android').expect(204);
      await clique('android').expect(204);
      await clique('ios').expect(204);
      expect(await linhas()).toEqual([{ data: '2026-10-18', hora: 9, quantidade: 1, android: 2, ios: 1 }]);
    });
  });

  describe('Esquema do Cenário: o que não conta (RN50)', () => {
    it.each([
      ['?origem=painel', () => clique('android').query({ origem: 'painel' })],
      ['robô', () => clique('android').set('User-Agent', 'WhatsApp/2.0')],
      ['Origin de outro site', () => clique('android').set('Origin', 'https://malicioso.com')],
    ])('Dado %s, então 204 e nada é contado', async (_nome, requisicao) => {
      expect((await requisicao()).status).toBe(204);
      expect(await linhas()).toEqual([]);
    });

    it('E o botão não exibido (loja sem liberação) também não conta', async () => {
      await liberar({ lojaIos: false });
      await clique('ios').expect(204);
      expect(await linhas()).toEqual([]);
    });
  });

  describe('Cenário: loja desconhecida, código inexistente ou lojista desativado', () => {
    it('Então 404 com o mesmo corpo do GET e nada é contado', async () => {
      const esperado = (await pagina('zzzzzzzz').expect(404)).text;
      expect((await clique('windows').expect(404)).text).toBe(esperado);
      expect((await clique('toString').expect(404)).text).toBe(esperado);
      expect((await clique('android', 'zzzzzzzz').expect(404)).text).toBe(esperado);

      await definirStatus(banco.sequelize, lojista.id, StatusLojista.DESATIVADO);
      app.app.get(PaginaPublicaCache).limpar();
      expect((await clique('android').expect(404)).text).toBe(esperado);
      expect(await linhas()).toEqual([]);
    });
  });

  describe('Cenário: falha no banco', () => {
    it('Então a resposta continua 204 e a métrica de falha da loja sobe', async () => {
      const falhas = async () =>
        (await app.app.get(MetricasService).cliquesLojaAppFalhas.get()).values.find(
          (v) => v.labels.loja === 'ios' && v.labels.motivo === 'erro',
        )?.value ?? 0;
      const sequelize = app.app.get(Sequelize);
      const original = sequelize.query.bind(sequelize);
      jest
        .spyOn(sequelize, 'query')
        .mockImplementation(((sql: unknown, opcoes: unknown) =>
          String(sql).includes('cliques_loja_ios')
            ? Promise.reject(new Error('banco fora'))
            : original(sql as string, opcoes as never)) as typeof sequelize.query);
      const antes = await falhas();

      await clique('ios').expect(204);

      expect(await falhas()).toBe(antes + 1);
      jest.restoreAllMocks();
      expect(await linhas()).toEqual([]);
    });
  });
});
