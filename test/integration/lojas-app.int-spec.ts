import { StatusLojista } from '../../src/modules/lojistas/models/status-lojista';
import { PaginaPublicaCache } from '../../src/modules/publico/services/pagina-publica.cache';
import { criarFilial, type FilialCriada } from '../factories/filial.factory';
import { definirFuncionalidades, umLojista, type LojistaCriado } from '../factories/lojista.factory';
import { AGORA_FIXO, criarApp, ipNovo, relogio, type AppDeTeste } from '../helpers/app-de-teste';
import { encerrarBanco, iniciarBanco, limparBanco, type BancoDeTeste } from '../helpers/banco-de-teste';

const ROTA = '/v1/painel/lojista/pagina';
const ANDROID = 'https://play.google.com/store/apps/details?id=br.com.loja';
const IOS = 'https://apps.apple.com/br/app/loja/id1234567890';

describe('Funcionalidade: botões das lojas de aplicativos (RN67, RN68, RN69)', () => {
  let banco: BancoDeTeste;
  let app: AppDeTeste;
  let lojista: LojistaCriado;
  let filial: FilialCriada;
  const auth = () => ({ Authorization: `Bearer ${lojista.token}` });
  const patch = (corpo: object) => app.http().patch(ROTA).set(auth()).send(corpo);
  const painel = async () => (await app.http().get(ROTA).set(auth()).expect(200)).body;
  const publica = () =>
    app
      .http()
      .get(`/v1/publico/filiais/${filial.codigoPublico}`)
      .set('X-Forwarded-For', ipNovo())
      .expect(200);
  /** O administrador altera direto no banco: a página só muda quando o cache vence. */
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
    app.app.get(PaginaPublicaCache).limpar();
    lojista = await umLojista().comStatus(StatusLojista.ATIVO).criar(app, banco.sequelize);
    filial = await criarFilial(app, lojista.token, { nome: 'Centro' });
  });
  afterEach(() => limparBanco(banco));
  afterAll(async () => {
    await app?.fechar();
    await encerrarBanco(banco);
  });

  describe('Cenário: loja liberada', () => {
    it('Então o PATCH grava o link sem espaços nas pontas, null remove e ausente mantém', async () => {
      await liberar({ lojaAndroid: true, lojaIos: true });
      const r = await patch({ lojasApp: { android: `  ${ANDROID} `, ios: IOS } }).expect(200);
      expect(r.body.lojasApp).toEqual({
        android: { liberado: true, url: ANDROID },
        ios: { liberado: true, url: IOS },
      });
      expect(await painel()).toEqual(r.body);

      const semIos = await patch({ lojasApp: { ios: null } }).expect(200);
      expect(semIos.body.lojasApp).toEqual({
        android: { liberado: true, url: ANDROID },
        ios: { liberado: true, url: null },
      });
    });

    it('E link de outro site dá 400 no campo, sem gravar', async () => {
      await liberar({ lojaAndroid: true });
      const r = await patch({
        lojasApp: { android: 'https://play.google.com.golpe.com/store/apps/details?id=x' },
      }).expect(400);
      expect(r.body.erro.codigo).toBe('VALIDACAO_INVALIDA');
      expect(r.body.erro.detalhes.campos).toHaveProperty(['lojasApp.android']);
      expect((await painel()).lojasApp.android.url).toBeNull();
    });
  });

  describe('Cenário: loja não liberada (RN67)', () => {
    it.each<[string, object, object]>([
      ['nenhuma liberada', {}, { android: ANDROID }],
      ['remoção com null', {}, { ios: null }],
      ['uma liberada e outra não', { lojaAndroid: true }, { android: ANDROID, ios: IOS }],
      ['"true" em texto', { lojaAndroid: 'true' }, { android: ANDROID }],
    ])(
      'Dado %s, então 403 FUNCIONALIDADE_NAO_LIBERADA e nada do PATCH é gravado',
      async (_nome, funcionalidades, lojasApp) => {
        await liberar(funcionalidades);
        const antes = await painel();
        const r = await patch({ exibirNomeCategoria: false, lojasApp }).expect(403);
        expect(r.body.erro.codigo).toBe('FUNCIONALIDADE_NAO_LIBERADA');
        expect(await painel()).toEqual(antes);
      },
    );
  });

  describe('Cenário: o administrador retira e devolve a liberação', () => {
    it('Então o link some do painel e da página, sobrevive a outras edições e volta igual', async () => {
      await liberar({ lojaAndroid: true });
      await patch({ lojasApp: { android: ANDROID } }).expect(200);
      expect((await publica()).body.lojista.lojasApp).toEqual({ android: ANDROID });

      await liberar({ lojaAndroid: false });
      expect((await painel()).lojasApp.android).toEqual({ liberado: false, url: null });
      expect((await publica()).body.lojista).not.toHaveProperty('lojasApp');

      // as duas telas que regravam a aparência preservam o link escondido
      await patch({ cores: { primaria: '#C8102E' } }).expect(200);
      await app
        .http()
        .patch('/v1/painel/lojista/identidade')
        .set(auth())
        .send({ corSecundaria: '#FFD100' })
        .expect(200);

      await liberar({ lojaAndroid: true });
      expect((await painel()).lojasApp.android).toEqual({ liberado: true, url: ANDROID });
      expect((await publica()).body.lojista.lojasApp).toEqual({ android: ANDROID });
    });
  });

  describe('Cenário: página pública (RN69)', () => {
    it('Então lojasApp vem ausente, parcial ou completo, e o ETag muda com o link', async () => {
      await liberar({ lojaAndroid: true, lojaIos: true });
      const sem = await publica();
      expect(sem.body.lojista).not.toHaveProperty('lojasApp');

      await patch({ lojasApp: { ios: IOS } }).expect(200);
      const parcial = await publica();
      expect(parcial.body.lojista.lojasApp).toEqual({ ios: IOS });
      expect(parcial.headers.etag).not.toBe(sem.headers.etag);

      await patch({ lojasApp: { android: ANDROID } }).expect(200);
      const completa = await publica();
      expect(completa.body.lojista.lojasApp).toEqual({ android: ANDROID, ios: IOS });
      expect(completa.headers.etag).not.toBe(parcial.headers.etag);
      expect(completa.text).not.toMatch(/liberad|funcionalidades/);
    });
  });
});
