import { StatusLojista } from '../../../src/modules/lojistas/models/status-lojista';
import { criarAcessos } from '../../factories/acesso-filial.factory';
import { criarFilial } from '../../factories/filial.factory';
import { definirFuncionalidades, umLojista, type LojistaCriado } from '../../factories/lojista.factory';
import { AGORA_FIXO, criarApp, relogio, type AppDeTeste } from '../../helpers/app-de-teste';
import { encerrarBanco, iniciarBanco, type BancoDeTeste } from '../../helpers/banco-de-teste';
import { descreverVazamentoEntreTenants } from '../../helpers/vazamento';

/** Relógio padrão: hoje = 2026-10-18 em São Paulo. */
describe('Funcionalidade: isolamento dos acessos entre lojistas (RNF04)', () => {
  let banco: BancoDeTeste;
  let app: AppDeTeste;
  let a: LojistaCriado;
  let b: LojistaCriado;

  beforeAll(async () => {
    relogio.agora = AGORA_FIXO;
    banco = await iniciarBanco();
    app = await criarApp(banco.url);
    a = await umLojista().comStatus(StatusLojista.ATIVO).criar(app, banco.sequelize);
    b = await umLojista().comStatus(StatusLojista.ATIVO).criar(app, banco.sequelize);
  });
  afterAll(async () => {
    await app?.fechar();
    await encerrarBanco(banco);
  });

  const resumo = (token: string, filialId?: string) =>
    app
      .http()
      .get('/v1/painel/acessos')
      .query({ periodo: 1, ...(filialId ? { filialId } : {}) })
      .set('Authorization', `Bearer ${token}`);

  descreverVazamentoEntreTenants(() => ({ app, tokenA: a.token, tokenB: b.token }), {
    nome: 'acessos da filial',
    criarComo: async (token) => {
      const filial = await criarFilial(app, token, { nome: 'Filial de A' });
      await criarAcessos(banco.sequelize, { tenantId: a.id, filialId: filial.id }, [
        { data: '2026-10-18', hora: 9, quantidade: 7 },
      ]);
      return { id: filial.id };
    },
    rotas: [
      { metodo: 'get', caminho: (id) => `/v1/painel/acessos?filialId=${id}` },
      { metodo: 'get', caminho: (id) => `/v1/painel/filiais/${id}/acessos/panfletos` },
    ],
    lerComo: async (token, id) => (await resumo(token, id)).body,
  });

  describe('Cenário: A e B com acessos no mesmo dia e hora', () => {
    it('Então o resumo de B não soma nem lista nada de A', async () => {
      const filialA = await criarFilial(app, a.token, { nome: 'Só de A' });
      const filialB = await criarFilial(app, b.token, { nome: 'Só de B' });
      await criarAcessos(banco.sequelize, { tenantId: a.id, filialId: filialA.id }, [
        { data: '2026-10-18', hora: 9, quantidade: 50 },
      ]);
      await criarAcessos(banco.sequelize, { tenantId: b.id, filialId: filialB.id }, [
        { data: '2026-10-18', hora: 9, quantidade: 3 },
      ]);
      const r = await resumo(b.token).expect(200);
      expect(r.body.total).toBe(3);
      expect(r.body.porFilial).toEqual([
        { filialId: filialB.id, nome: 'Só de B', excluida: false, total: 3, cliquesWhatsapp: 0 },
      ]);
    });
  });

  describe('Cenário: cliques nas lojas de aplicativos de A nunca entram no resumo de B (RN70, RNF04)', () => {
    it('Então B só vê os próprios cliques e só as lojas liberadas para ele', async () => {
      const filialA = await criarFilial(app, a.token, { nome: 'Lojas de A' });
      const filialB = await criarFilial(app, b.token, { nome: 'Lojas de B' });
      await definirFuncionalidades(banco.sequelize, a.id, { lojaAndroid: true, lojaIos: true });
      await definirFuncionalidades(banco.sequelize, b.id, { lojaAndroid: true });
      await criarAcessos(banco.sequelize, { tenantId: a.id, filialId: filialA.id }, [
        { data: '2026-10-18', hora: 11, quantidade: 0, cliquesLojaAndroid: 40, cliquesLojaIos: 30 },
      ]);
      await criarAcessos(banco.sequelize, { tenantId: b.id, filialId: filialB.id }, [
        { data: '2026-10-18', hora: 11, quantidade: 0, cliquesLojaAndroid: 2 },
      ]);
      expect((await resumo(b.token).expect(200)).body.cliquesLojasApp).toEqual({ android: 2 });
      expect((await resumo(a.token).expect(200)).body.cliquesLojasApp).toEqual({ android: 40, ios: 30 });
    });
  });

  describe('Cenário: cliques no WhatsApp de A nunca entram no resumo de B (RN64, RNF04)', () => {
    it('Então cliquesWhatsapp, porFilial e porDia de B só têm os cliques de B', async () => {
      const filialA = await criarFilial(app, a.token, { nome: 'Cliques de A' });
      const filialB = await criarFilial(app, b.token, { nome: 'Cliques de B' });
      await criarAcessos(banco.sequelize, { tenantId: a.id, filialId: filialA.id }, [
        { data: '2026-10-18', hora: 10, quantidade: 0, cliquesWhatsapp: 40 },
      ]);
      await criarAcessos(banco.sequelize, { tenantId: b.id, filialId: filialB.id }, [
        { data: '2026-10-18', hora: 10, quantidade: 2, cliquesWhatsapp: 1 },
      ]);
      const r = await resumo(b.token).expect(200);
      expect(r.body.cliquesWhatsapp).toBe(1);
      expect(r.body.porDia).toEqual([{ data: '2026-10-18', total: expect.any(Number), cliquesWhatsapp: 1 }]);
      expect(r.body.porFilial.map((f: { filialId: string }) => f.filialId)).not.toContain(filialA.id);
      expect(r.body.porFilial.find((f: { filialId: string }) => f.filialId === filialB.id)).toMatchObject({
        cliquesWhatsapp: 1,
      });
    });
  });
});
