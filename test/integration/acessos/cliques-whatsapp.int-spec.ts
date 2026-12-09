import { Sequelize } from 'sequelize-typescript';
import { v7 as uuidv7 } from 'uuid';
import { MetricasService } from '../../../src/common/observabilidade/metricas.service';
import { StatusLojista } from '../../../src/modules/lojistas/models/status-lojista';
import { PaginaPublicaCache } from '../../../src/modules/publico/services/pagina-publica.cache';
import { criarAcessos, lerAcessosECliques } from '../../factories/acesso-filial.factory';
import { criarFilial, type FilialCriada } from '../../factories/filial.factory';
import { definirStatus, umLojista, type LojistaCriado } from '../../factories/lojista.factory';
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
describe('Funcionalidade: contagem de cliques no WhatsApp (RN64, D6–D10)', () => {
  let banco: BancoDeTeste;
  let app: AppDeTeste;
  let lojista: LojistaCriado;
  let filial: FilialCriada;

  const auth = () => ({ Authorization: `Bearer ${lojista.token}` });
  const clique = (codigo = filial.codigoPublico, ip = ipNovo()) =>
    app
      .http()
      .post(`/v1/publico/filiais/${codigo}/cliques-whatsapp`)
      .set('X-Forwarded-For', ip)
      .set('Content-Type', 'text/plain');
  const pagina = (codigo = filial.codigoPublico) =>
    app.http().get(`/v1/publico/filiais/${codigo}`).set('X-Forwarded-For', ipNovo());
  const linhas = (filialId = filial.id) => lerAcessosECliques(banco.sequelize, filialId);
  const falhasDeClique = async (motivo: string) =>
    (await app.app.get(MetricasService).cliquesWhatsappFalhas.get()).values.find(
      (v) => v.labels.motivo === motivo,
    )?.value ?? 0;

  beforeAll(async () => {
    banco = await iniciarBanco();
    app = await criarApp(banco.url);
  });
  beforeEach(async () => {
    relogio.agora = AGORA_FIXO;
    app.app.get(PaginaPublicaCache).limpar();
    lojista = await umLojista().comStatus(StatusLojista.ATIVO).criar(app, banco.sequelize);
    filial = await criarFilial(app, lojista.token, { nome: 'Centro', whatsapp: '(11) 91234-5678' });
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await limparBanco(banco);
  });
  afterAll(async () => {
    relogio.agora = AGORA_FIXO;
    await app?.fechar();
    await encerrarBanco(banco);
  });

  describe('Cenário: navegador comum clica no botão', () => {
    it('Então 204 sem corpo e cliques_whatsapp sobe 1 na hora local da filial', async () => {
      const r = await clique().set('User-Agent', CELULAR).send('');
      expect(r.status).toBe(204);
      expect(r.text).toBe('');
      expect(r.headers['cache-control']).toBe('no-store');
      expect(await linhas()).toEqual([{ data: '2026-10-18', hora: 9, quantidade: 0, cliquesWhatsapp: 1 }]);
    });

    it('E cada toque conta, sem dedupe, na mesma linha do acesso da hora', async () => {
      await pagina().set('User-Agent', CELULAR).expect(200);
      await clique().set('User-Agent', CELULAR).expect(204);
      await clique().set('User-Agent', CELULAR).expect(204);
      expect(await linhas()).toEqual([{ data: '2026-10-18', hora: 9, quantidade: 1, cliquesWhatsapp: 2 }]);
    });

    it('E um tenantId no corpo é ignorado: o clique vai para o dono da filial', async () => {
      const outro = await umLojista().comStatus(StatusLojista.ATIVO).criar(app, banco.sequelize);
      await clique()
        .set('User-Agent', CELULAR)
        .set('Content-Type', 'application/json')
        .send({ tenantId: outro.id, filialId: uuidv7() })
        .expect(204);
      const [registros] = (await banco.sequelize.query(
        'SELECT tenant_id AS "tenantId", filial_id AS "filialId" FROM acessos_filial',
      )) as [{ tenantId: string; filialId: string }[], unknown];
      expect(registros).toEqual([{ tenantId: lojista.id, filialId: filial.id }]);
    });
  });

  describe('Cenário: só a página pública dispara o clique (SEC-5)', () => {
    it('Dado Origin igual ao PUBLIC_BASE_URL, então conta', async () => {
      await clique().set('User-Agent', CELULAR).set('Origin', PUBLIC_BASE_URL).expect(204);
      expect(await linhas()).toHaveLength(1);
    });

    it.each(['https://malicioso.com', 'null'])(
      'Dado Origin %s, então 204 e nada é contado',
      async (origin) => {
        await clique().set('User-Agent', CELULAR).set('Origin', origin).expect(204);
        expect(await linhas()).toEqual([]);
      },
    );
  });

  describe('Cenário: hora local no fuso da filial (RN53)', () => {
    it('Dado filial em Manaus às 00:30 de Brasília, então grava 23h do dia anterior', async () => {
      const manaus = await criarFilial(app, lojista.token, {
        nome: 'Manaus',
        fusoHorario: 'America/Manaus',
        whatsapp: '(92) 98765-4321',
      });
      relogio.agora = new Date('2026-10-19T03:30:00Z');
      await clique(manaus.codigoPublico).set('User-Agent', CELULAR).expect(204);
      expect(await linhas(manaus.id)).toEqual([
        { data: '2026-10-18', hora: 23, quantidade: 0, cliquesWhatsapp: 1 },
      ]);
    });
  });

  describe('Esquema do Cenário: o que não conta (RN50, D9)', () => {
    it.each([
      ['?origem=painel', () => clique().set('User-Agent', CELULAR).query({ origem: 'painel' })],
      ['UA WhatsApp/2.0', () => clique().set('User-Agent', 'WhatsApp/2.0')],
      ['UA vazio', () => clique().set('User-Agent', '')],
    ])('Dado %s, então 204 e nada é contado', async (_nome, requisicao) => {
      expect((await requisicao()).status).toBe(204);
      expect(await linhas()).toEqual([]);
    });
  });

  describe('Cenário: filial sem WhatsApp (D8)', () => {
    it('Então 204 e nada é contado', async () => {
      const sem = await criarFilial(app, lojista.token, { nome: 'Sem WhatsApp' });
      await clique(sem.codigoPublico).set('User-Agent', CELULAR).expect(204);
      expect(await linhas(sem.id)).toEqual([]);
    });

    it('E depois que o lojista remove o número, o clique para de contar (cache invalidado)', async () => {
      await clique().set('User-Agent', CELULAR).expect(204);
      await app
        .http()
        .patch(`/v1/painel/filiais/${filial.id}`)
        .set(auth())
        .send({ whatsapp: null })
        .expect(200);
      await clique().set('User-Agent', CELULAR).expect(204);
      expect(await linhas()).toEqual([{ data: '2026-10-18', hora: 9, quantidade: 0, cliquesWhatsapp: 1 }]);
    });
  });

  describe('Cenário: código inexistente ou lojista desativado (RN35)', () => {
    it('Então 404 com o mesmo corpo do GET e nada é contado', async () => {
      const get = await pagina('zzzzzzzz').set('User-Agent', CELULAR).expect(404);
      const inexistente = await clique('zzzzzzzz').set('User-Agent', CELULAR).expect(404);
      expect(inexistente.text).toBe(get.text);
      // INFO-1: o 404 do GET é cacheável por 10 s; o do POST, não
      expect(get.headers['cache-control']).toBe('public, max-age=10');
      expect(inexistente.headers['cache-control']).toBe('no-store');

      await definirStatus(banco.sequelize, lojista.id, StatusLojista.DESATIVADO);
      app.app.get(PaginaPublicaCache).limpar();
      const desativado = await clique().set('User-Agent', CELULAR).expect(404);
      expect(desativado.text).toBe(get.text);

      const [registros] = await banco.sequelize.query('SELECT 1 FROM acessos_filial');
      expect(registros).toEqual([]);
    });
  });

  describe('Cenário: clique numa hora sem acesso', () => {
    it('Então cria a linha com quantidade = 0, e total, pico e acessos por panfleto não mudam', async () => {
      await banco.sequelize.query(
        `INSERT INTO panfletos (id, tenant_id, filial_id, imagem_path, imagem_largura, imagem_altura, data_inicio)
         VALUES (:id, :t, :f, 'x.webp', 10, 10, '2026-10-10')`,
        { replacements: { id: uuidv7(), t: lojista.id, f: filial.id } },
      );
      await criarAcessos(banco.sequelize, { tenantId: lojista.id, filialId: filial.id }, [
        { data: '2026-10-17', hora: 20, quantidade: 120 },
      ]);
      const resumo = () => app.http().get('/v1/painel/acessos').query({ periodo: 7 }).set(auth()).expect(200);
      const porPanfleto = () =>
        app
          .http()
          .get(`/v1/painel/filiais/${filial.id}/acessos/panfletos`)
          .query({ periodo: 7 })
          .set(auth())
          .expect(200);
      const [resumoAntes, panfletosAntes] = [(await resumo()).body, (await porPanfleto()).body];

      await clique().set('User-Agent', CELULAR).expect(204);

      expect(await linhas()).toContainEqual({
        data: '2026-10-18',
        hora: 9,
        quantidade: 0,
        cliquesWhatsapp: 1,
      });
      const resumoDepois = (await resumo()).body;
      expect(resumoDepois.total).toBe(resumoAntes.total);
      expect(resumoDepois.pico).toEqual(resumoAntes.pico);
      expect(resumoDepois.cliquesWhatsapp).toBe(1);
      expect((await porPanfleto()).body).toEqual(panfletosAntes);
    });
  });

  describe('Cenário: falha no banco (D10)', () => {
    it('Então a resposta continua 204 e a métrica de falha sobe', async () => {
      const sequelize = app.app.get(Sequelize);
      const original = sequelize.query.bind(sequelize);
      jest
        .spyOn(sequelize, 'query')
        .mockImplementation(((sql: unknown, opcoes: unknown) =>
          String(sql).includes('cliques_whatsapp')
            ? Promise.reject(new Error('banco fora'))
            : original(sql as string, opcoes as never)) as typeof sequelize.query);
      const antes = await falhasDeClique('erro');

      await clique().set('User-Agent', CELULAR).expect(204);

      expect(await falhasDeClique('erro')).toBe(antes + 1);
      jest.restoreAllMocks();
      expect(await linhas()).toEqual([]);
    });
  });

  describe('Cenário: rate limit da rota pública', () => {
    it('Dado mais de 300 POST por minuto do mesmo IP, então 429 MUITAS_TENTATIVAS', async () => {
      const ip = ipNovo();
      for (let i = 0; i < 300; i++)
        expect((await clique(undefined, ip).set('User-Agent', '')).status).toBe(204);
      const excedida = await clique(undefined, ip).set('User-Agent', '');
      expect(excedida.status).toBe(429);
      expect(excedida.body.erro.codigo).toBe('MUITAS_TENTATIVAS');
    });
  });
});
