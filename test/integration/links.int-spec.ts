import jsQR from 'jsqr';
import { PDFDocument } from 'pdf-lib';
import { PNG } from 'pngjs';
import { StatusLojista } from '../../src/modules/lojistas/models/status-lojista';
import { PaginaPublicaCache } from '../../src/modules/publico/services/pagina-publica.cache';
import { criarCategoria, type CategoriaCriada } from '../factories/categoria.factory';
import { criarFilial, type FilialCriada } from '../factories/filial.factory';
import {
  definirFuncionalidades,
  definirStatus,
  umLojista,
  type LojistaCriado,
} from '../factories/lojista.factory';
import { criarProduto, inserirProduto } from '../factories/produto.factory';
import { AGORA_FIXO, criarApp, ipNovo, relogio, type AppDeTeste } from '../helpers/app-de-teste';
import { encerrarBanco, iniciarBanco, limparBanco, type BancoDeTeste } from '../helpers/banco-de-teste';
import { descreverVazamentoEntreTenants } from '../helpers/vazamento';

const NAVEGADOR = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) Safari/604.1';
const LIBERADO = { linkProduto: true, linkCategoria: true };

interface Link {
  codigo: string;
  url: string;
  acessos: number;
}

describe('Funcionalidade: link e QR Code por produto e por categoria (RN72–RN83)', () => {
  let banco: BancoDeTeste;
  let app: AppDeTeste;
  let lojista: LojistaCriado;
  let filial: FilialCriada;
  let categoria: CategoriaCriada;

  const auth = () => ({ Authorization: `Bearer ${lojista.token}` });
  const raiz = () => `/v1/painel/filiais/${filial.id}`;
  const get = (rota: string) => app.http().get(`${raiz()}${rota}`).set(auth());
  const patch = (rota: string, corpo: object) => app.http().patch(`${raiz()}${rota}`).set(auth()).send(corpo);
  const sql = async <T>(q: string, replacements: Record<string, unknown> = {}) =>
    (await banco.sequelize.query(q, { replacements }))[0] as T[];
  const liberar = async (funcionalidades: object) => {
    await definirFuncionalidades(banco.sequelize, lojista.id, funcionalidades);
    app.app.get(PaginaPublicaCache).limpar();
  };
  const publica = (link?: string, codigo = filial.codigoPublico) =>
    app
      .http()
      .get(`/v1/publico/filiais/${codigo}`)
      .query(link === undefined ? {} : { link })
      .set('X-Forwarded-For', ipNovo())
      .set('User-Agent', NAVEGADOR);
  const comLink = async (nome = 'Café 500g', dados: object = {}) => {
    const p = await criarProduto(app, lojista.token, filial.id, categoria.id, {
      nome,
      linkAtivo: true,
      ...dados,
    });
    return { id: p.id, link: (p as unknown as { link: Link }).link };
  };
  const ligarCategoria = async (linkAtivo = true): Promise<Link> =>
    (await patch(`/categorias/${categoria.id}`, { nome: 'Mercearia', linkAtivo }).expect(200)).body.link;
  /** Vencido só existe por SQL; o link também, porque a API não edita vencido. */
  const vencidoComLink = async (codigo: string, nome = 'Vencido') => {
    const id = await inserirProduto(banco.sequelize, {
      tenantId: lojista.id,
      filialId: filial.id,
      categoriaId: categoria.id,
      nome,
      inicio: '2026-10-01',
      limite: '2026-10-10',
    });
    await sql(
      `INSERT INTO links_itens (codigo, tenant_id, filial_id, produto_id) VALUES (:codigo, :t, :f, :id)`,
      { codigo, t: lojista.id, f: filial.id, id },
    );
    return id;
  };
  const acessos = async (codigo: string) =>
    (await sql<{ acessos: number }>('SELECT acessos FROM links_itens WHERE codigo = :codigo', { codigo }))[0]!
      .acessos;
  const acessosDaFilial = async () =>
    (await sql<{ n: number }>('SELECT COALESCE(sum(quantidade), 0)::int AS n FROM acessos_filial'))[0]!.n;

  beforeAll(async () => {
    banco = await iniciarBanco();
    app = await criarApp(banco.url);
  });
  beforeEach(async () => {
    relogio.agora = AGORA_FIXO;
    app.app.get(PaginaPublicaCache).limpar();
    lojista = await umLojista().comStatus(StatusLojista.ATIVO).criar(app, banco.sequelize);
    filial = await criarFilial(app, lojista.token, { nome: 'Centro' });
    categoria = await criarCategoria(app, lojista.token, filial.id, 'Mercearia');
    await liberar(LIBERADO);
  });
  afterEach(() => limparBanco(banco));
  afterAll(async () => {
    await app?.fechar();
    await encerrarBanco(banco);
  });

  describe('Cenário: liberação (RN72)', () => {
    it('Então a rota mostra as chaves e, sem elas, linkAtivo dá 403 e nada é gravado', async () => {
      const rota = () => app.http().get('/v1/painel/lojista/funcionalidades').set(auth()).expect(200);
      expect((await rota()).body).toEqual(LIBERADO);
      const { id } = await comLink();
      await liberar({ linkProduto: false, linkCategoria: 'true' });
      expect((await rota()).body).toEqual({ linkProduto: false, linkCategoria: false });

      for (const linkAtivo of [true, false]) {
        const criacao = { nome: 'Novo', categoriaId: categoria.id, precoPromocionalCentavos: 100, linkAtivo };
        const respostas = [
          await app.http().post(`${raiz()}/produtos`).set(auth()).send(criacao),
          await patch(`/produtos/${id}`, { nome: 'Outro', linkAtivo }),
          await app.http().post(`${raiz()}/categorias`).set(auth()).send({ nome: 'Nova', linkAtivo }),
          await patch(`/categorias/${categoria.id}`, { nome: 'Outra', linkAtivo }),
        ];
        for (const r of respostas) {
          expect(r.status).toBe(403);
          expect(r.body.erro.codigo).toBe('FUNCIONALIDADE_NAO_LIBERADA');
        }
      }
      const produtos = (await get('/produtos').expect(200)).body.itens;
      expect(produtos.map((p: { nome: string; link: unknown }) => [p.nome, p.link])).toEqual([
        ['Café 500g', null],
      ]);
      expect((await get('/categorias').expect(200)).body.itens).toHaveLength(1);
    });
  });

  describe('Cenário: ligar, desligar e renomear (RN73)', () => {
    it('Então o código e o total são os mesmos ao desligar, religar e renomear', async () => {
      const { id, link } = await comLink();
      expect(link.url).toBe(`https://tabloide.app/f/${filial.codigoPublico}/${link.codigo}`);
      await publica(link.codigo).expect(200);
      const editar = async (corpo: object) => (await patch(`/produtos/${id}`, corpo).expect(200)).body.link;
      expect(await editar({ linkAtivo: false })).toBeNull();
      expect(await editar({ linkAtivo: true })).toEqual({ ...link, acessos: 1 });
      expect(await editar({ nome: 'Café Torrado' })).toEqual({ ...link, acessos: 1 });
      expect((await get(`/produtos/${id}`).expect(200)).body.link).toEqual({ ...link, acessos: 1 });
    });

    it('E o multipart aceita "true" e recusa outro texto', async () => {
      const enviar = (linkAtivo: string) =>
        app
          .http()
          .post(`${raiz()}/produtos`)
          .set(auth())
          .field({ nome: 'Leite', categoriaId: categoria.id, precoPromocionalCentavos: '499', linkAtivo });
      expect((await enviar('true').expect(201)).body.link.codigo).toMatch(/^\w{8}$/);
      expect((await enviar('false').expect(201)).body.link).toBeNull();
      expect((await enviar('sim').expect(400)).body.erro.codigo).toBe('VALIDACAO_INVALIDA');
    });

    it('E a categoria com o mesmo nome grava só o link', async () => {
      const link = await ligarCategoria();
      expect((await get('/categorias').expect(200)).body.itens[0].link).toEqual(link);
      expect(await ligarCategoria(false)).toBeNull();
      expect(await ligarCategoria()).toEqual(link);
    });

    it('E requisições simultâneas ligando o mesmo item geram um só código', async () => {
      const { id } = await criarProduto(app, lojista.token, filial.id, categoria.id);
      const respostas = await Promise.all(
        Array.from({ length: 4 }, () => patch(`/produtos/${id}`, { linkAtivo: true })),
      );
      expect(respostas.map((r) => r.status)).toEqual([200, 200, 200, 200]);
      expect(new Set(respostas.map((r) => r.body.link.codigo)).size).toBe(1);
      const categorias = await Promise.all(Array.from({ length: 4 }, () => ligarCategoria()));
      expect(new Set(categorias.map((l) => l.codigo)).size).toBe(1);
    });

    it('E produto vencido reativado volta ao ar com o mesmo link (RN26)', async () => {
      const id = await vencidoComLink('w4Tn9cHb');
      const r = await patch(`/produtos/${id}`, { dataLimite: '2026-10-30' }).expect(200);
      expect(r.body).toMatchObject({ situacao: 'VIGENTE', link: { codigo: 'w4Tn9cHb' } });
    });
  });

  describe('Cenário: categoria com link renomeada e excluída (RN73, RN75, RN79)', () => {
    it('Então renomear mantém código e total, e excluída avisa na página e segue na lista', async () => {
      const link = await ligarCategoria();
      await publica(link.codigo).expect(200);
      const renomeada = await patch(`/categorias/${categoria.id}`, { nome: 'Empório' }).expect(200);
      expect(renomeada.body.link).toEqual({ ...link, acessos: 1 });

      await app.http().delete(`${raiz()}/categorias/${categoria.id}`).set(auth()).expect(204);
      expect((await publica(link.codigo).expect(200)).body.link).toEqual({
        tipo: 'CATEGORIA',
        disponivel: false,
      });
      expect((await get('/links').expect(200)).body.itens).toEqual([
        expect.objectContaining({ codigo: link.codigo, nome: 'Empório', situacao: 'EXCLUIDO', acessos: 2 }),
      ]);
      await get(`/links/${link.codigo}/etiqueta`).expect(409);
    });
  });

  describe('Cenário: página pública com ?link (RN74–RN77)', () => {
    it('Então produto e categoria no ar vêm com a página inteira, e cada abertura conta uma vez', async () => {
      const { link } = await comLink();
      await criarProduto(app, lojista.token, filial.id, categoria.id, { nome: 'Arroz' });
      const daCategoria = await ligarCategoria();

      const p = await publica(link.codigo).expect(200);
      expect(p.body.link).toEqual({
        tipo: 'PRODUTO',
        disponivel: true,
        categorias: [
          { nome: 'Mercearia', produtos: [{ nome: 'Café 500g', precoPromocionalCentavos: 2199 }] },
        ],
      });
      expect(p.body.estrutura.categorias[0].produtos).toHaveLength(2);
      expect(p.text).not.toContain(categoria.id);
      const c = await publica(daCategoria.codigo).expect(200);
      expect(c.body.link.categorias[0].produtos.map((x: { nome: string }) => x.nome)).toEqual([
        'Arroz',
        'Café 500g',
      ]);
      expect([await acessos(link.codigo), await acessos(daCategoria.codigo)]).toEqual([1, 1]);
      expect(await acessosDaFilial()).toBe(2);

      const { etag } = p.headers;
      expect(etag).not.toBe(c.headers.etag);
      await publica(link.codigo).set('If-None-Match', etag!).expect(304);
      expect(await acessos(link.codigo)).toBe(2);
      await publica(link.codigo).query({ origem: 'painel' }).expect(200);
      await publica(link.codigo).set('User-Agent', 'WhatsApp/2.23').expect(200);
      expect([await acessos(link.codigo), await acessosDaFilial()]).toEqual([2, 3]);
    });

    it('E item agendado, vencido, excluído ou categoria vazia dá disponivel false e conta', async () => {
      const agendado = await comLink('Agendado', { dataInicio: '2026-10-25' });
      const excluido = await comLink('Excluído');
      await app.http().delete(`${raiz()}/produtos/${excluido.id}`).set(auth()).expect(204);
      await vencidoComLink('w4Tn9cHb');
      const daCategoria = await ligarCategoria();
      for (const [codigo, tipo] of [
        [agendado.link.codigo, 'PRODUTO'],
        [excluido.link.codigo, 'PRODUTO'],
        ['w4Tn9cHb', 'PRODUTO'],
        [daCategoria.codigo, 'CATEGORIA'],
      ] as const) {
        expect((await publica(codigo).expect(200)).body.link).toEqual({ tipo, disponivel: false });
        expect(await acessos(codigo)).toBe(1);
      }
    });

    it('E link desligado, de outra filial, inexistente, mal formado ou sem liberação some da resposta', async () => {
      const { id, link } = await comLink();
      const outra = await criarFilial(app, lojista.token, { nome: 'Bairro' });
      expect((await publica(link.codigo, outra.codigoPublico).expect(200)).body).not.toHaveProperty('link');
      for (const codigo of ['zzzzzzzz', 'x', "' OR 1=1"])
        expect((await publica(codigo).expect(200)).body).not.toHaveProperty('link');
      await patch(`/produtos/${id}`, { linkAtivo: false }).expect(200);
      const antes = await acessosDaFilial();
      const desligado = await publica(link.codigo).expect(200);
      expect(await acessosDaFilial()).toBe(antes + 1);
      expect(desligado.body).not.toHaveProperty('link');
      expect(desligado.headers.etag).toBe((await publica().expect(200)).headers.etag);
      await patch(`/produtos/${id}`, { linkAtivo: true }).expect(200);
      await liberar({ linkProduto: false });
      const semLiberacao = await acessosDaFilial();
      expect((await publica(link.codigo).expect(200)).body).not.toHaveProperty('link');
      expect(await acessosDaFilial()).toBe(semLiberacao + 1);
      expect(await acessos(link.codigo)).toBe(0);
    });

    it('E lojista não ativo dá 404', async () => {
      const { link } = await comLink();
      await definirStatus(banco.sequelize, lojista.id, StatusLojista.DESATIVADO);
      app.app.get(PaginaPublicaCache).limpar();
      await publica(link.codigo).expect(404);
    });
  });

  describe('Cenário: QR Code e etiqueta (RN78)', () => {
    it('Então o PNG decodifica para a URL do link e o ETag dá 304', async () => {
      const { link } = await comLink();
      const r = await get(`/links/${link.codigo}/qrcode?formato=png&tamanho=256`).expect(200);
      const png = PNG.sync.read(r.body as Buffer);
      expect(jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data).toBe(link.url);
      await get(`/links/${link.codigo}/qrcode?formato=png&tamanho=256`)
        .set('If-None-Match', r.headers.etag!)
        .expect(304);
    });

    it('E a etiqueta é um PDF de 1 página; preço em categoria 400, vencido 409, desligado 404, sem liberação 403', async () => {
      const { id, link } = await comLink();
      const pdf = await get(`/links/${link.codigo}/etiqueta?preco=1`).expect(200);
      expect(pdf.headers['cache-control']).toBe('private, no-store');
      expect((await PDFDocument.load(pdf.body as Buffer)).getPageCount()).toBe(1);

      const daCategoria = await ligarCategoria();
      await get(`/links/${daCategoria.codigo}/etiqueta`).expect(200);
      await get(`/links/${daCategoria.codigo}/etiqueta?preco=1`).expect(400);
      await vencidoComLink('w4Tn9cHb');
      expect((await get('/links/w4Tn9cHb/etiqueta').expect(409)).body.erro.codigo).toBe('ITEM_NAO_EDITAVEL');
      await get('/links/w4Tn9cHb/qrcode').expect(200);

      await liberar({ linkCategoria: false });
      await get(`/links/${daCategoria.codigo}/qrcode`).expect(403);
      await patch(`/produtos/${id}`, { linkAtivo: false }).expect(200);
      for (const rota of ['qrcode', 'etiqueta']) await get(`/links/${link.codigo}/${rota}`).expect(404);
    });
  });

  describe('Cenário: página QR Codes (RN79, RN81–RN83)', () => {
    const lista = async (query = '') => (await get(`/links${query}`).expect(200)).body;

    it('Então ordena, situa, pagina e busca sem acento, com a filial fora do total', async () => {
      const cafe = await comLink('Café 500g');
      await comLink('Agendado', { dataInicio: '2026-10-25' });
      const excluido = await comLink('Abacate');
      await app.http().delete(`${raiz()}/produtos/${excluido.id}`).set(auth()).expect(204);
      await vencidoComLink('w4Tn9cHb');
      await ligarCategoria();
      const vazia = await app
        .http()
        .post(`${raiz()}/categorias`)
        .set(auth())
        .send({ nome: 'Bebidas', linkAtivo: true })
        .expect(201);
      expect(vazia.body.link).not.toBeNull();

      const r = await lista();
      expect(r.filial).toEqual({
        nome: 'Centro',
        url: `https://tabloide.app/f/${filial.codigoPublico}`,
        ativo: true,
      });
      expect(
        r.itens.map((i: { tipo: string; nome: string; situacao: string }) => [i.tipo, i.nome, i.situacao]),
      ).toEqual([
        ['CATEGORIA', 'Bebidas', 'SEM_OFERTAS'],
        ['CATEGORIA', 'Mercearia', 'NO_AR'],
        ['PRODUTO', 'Agendado', 'AGENDADO'],
        ['PRODUTO', 'Café 500g', 'NO_AR'],
        ['PRODUTO', 'Vencido', 'VENCIDO'],
        ['PRODUTO', 'Abacate', 'EXCLUIDO'],
      ]);
      expect(r).toMatchObject({ total: 6, pagina: 1, porPagina: 50 });

      const busca = await lista('?busca=CAFE');
      expect(busca.total).toBe(1);
      expect(busca.itens[0]).toMatchObject({ ...cafe.link, ativo: true });
      const segunda = await lista('?pagina=2&porPagina=4');
      expect([segunda.total, segunda.itens.length]).toEqual([6, 2]);
      const alem = await lista('?pagina=9');
      expect([alem.total, alem.itens.length, alem.filial.nome]).toEqual([6, 0, 'Centro']);
    });

    it('E vencido e excluído ligam e desligam sem mudar o produto', async () => {
      const vencido = await vencidoComLink('w4Tn9cHb');
      const excluido = await comLink('Excluído');
      await app.http().delete(`${raiz()}/produtos/${excluido.id}`).set(auth()).expect(204);
      const produtos = () =>
        sql('SELECT * FROM produtos WHERE id IN (:ids) ORDER BY id', { ids: [vencido, excluido.id] });
      const antes = await produtos();
      for (const [codigo, situacao] of [
        ['w4Tn9cHb', 'VENCIDO'],
        [excluido.link.codigo, 'EXCLUIDO'],
      ])
        for (const ativo of [false, false, true])
          expect((await patch(`/links/${codigo}`, { ativo }).expect(200)).body).toMatchObject({
            codigo,
            situacao,
            ativo,
          });
      expect(await produtos()).toEqual(antes);
    });

    it('E o lote inclui a filial, conta só o que mudou, não cria link e nunca muda o endereço', async () => {
      const { link } = await comLink();
      await ligarCategoria();
      await criarProduto(app, lojista.token, filial.id, categoria.id, { nome: 'Sem link' });
      const urls = async () => (await lista()).itens.map((i: { url: string }) => i.url);
      const antes = await urls();
      expect((await patch('/links', { ativo: false }).expect(200)).body).toEqual({ alterados: 3 });
      await publica().expect(404);
      expect((await patch('/links', { ativo: false }).expect(200)).body).toEqual({ alterados: 0 });
      for (const corpo of [
        { ativo: true, codigo: 'aaaaaaaa' },
        { ativo: true, url: 'x' },
      ])
        for (const rota of ['/links', '/links/filial', `/links/${link.codigo}`])
          await patch(rota, corpo).expect(400);
      expect((await patch('/links', { ativo: true }).expect(200)).body).toEqual({ alterados: 3 });
      expect(await urls()).toEqual(antes);
      await publica(link.codigo).expect(200);
    });

    it('E o tipo não liberado fica fora da lista e do lote; sem nenhum, 403', async () => {
      const { link } = await comLink();
      const daCategoria = await ligarCategoria();
      await liberar({ linkCategoria: false });
      expect((await lista()).itens.map((i: { tipo: string }) => i.tipo)).toEqual(['PRODUTO']);
      await patch(`/links/${daCategoria.codigo}`, { ativo: false }).expect(403);
      expect((await patch('/links', { ativo: false }).expect(200)).body).toEqual({ alterados: 2 });
      const ativos = await sql('SELECT codigo, ativo FROM links_itens');
      expect(ativos).toEqual(
        expect.arrayContaining([
          { codigo: link.codigo, ativo: false },
          { codigo: daCategoria.codigo, ativo: true },
        ]),
      );
      await liberar({ linkProduto: false });
      await get('/links').expect(403);
      for (const rota of ['/links', '/links/filial', `/links/${link.codigo}`])
        await patch(rota, { ativo: true }).expect(403);
    });
  });

  describe('Cenário: QR Code da filial desligado (RN80, RN82)', () => {
    it('Então 404 na página, nos links e nos cliques, sem contar; religar vale na hora', async () => {
      const { link } = await comLink();
      await publica(link.codigo).expect(200);
      const r = await patch('/links/filial', { ativo: false }).expect(200);
      expect(r.body).toEqual({
        nome: 'Centro',
        url: `https://tabloide.app/f/${filial.codigoPublico}`,
        ativo: false,
      });
      expect((await get('').expect(200)).body.qrCodeAtivo).toBe(false);
      for (let i = 0; i < 2; i += 1) {
        await publica().expect(404);
        await publica(link.codigo).expect(404);
      }
      await app
        .http()
        .post(`/v1/publico/filiais/${filial.codigoPublico}/cliques-whatsapp`)
        .set('X-Forwarded-For', ipNovo())
        .set('User-Agent', NAVEGADOR)
        .expect(404);
      expect([await acessos(link.codigo), await acessosDaFilial()]).toEqual([1, 1]);

      await patch('/links/filial', { ativo: true }).expect(200);
      expect((await publica(link.codigo).expect(200)).body.link.disponivel).toBe(true);
      const trilha = await sql<{ valor_novo: string }>(
        `SELECT valor_novo FROM auditoria_alteracoes WHERE campo = 'qrcodeAtivo' ORDER BY id`,
      );
      expect(trilha.map((l) => l.valor_novo)).toEqual(['false', 'true']);
    });

    it('E retirar as duas liberações devolve a página ao ar; liberar de novo, 404 outra vez', async () => {
      await patch('/links/filial', { ativo: false }).expect(200);
      await liberar({ linkProduto: false, linkCategoria: false });
      await publica().expect(200);
      expect((await get('').expect(200)).body.qrCodeAtivo).toBe(true);
      await liberar({ linkProduto: true });
      await publica().expect(404);
    });
  });

  describe('Isolamento entre lojistas', () => {
    let tokenB: string;
    beforeEach(async () => {
      const b = await umLojista().comStatus(StatusLojista.ATIVO).criar(app, banco.sequelize);
      await definirFuncionalidades(banco.sequelize, b.id, LIBERADO);
      tokenB = b.token;
    });

    /** O id é "<filial>/links/<código>": o B tem o caminho completo do recurso de A. */
    descreverVazamentoEntreTenants(() => ({ app, tokenA: lojista.token, tokenB }), {
      nome: 'links',
      criarComo: async () => ({ id: `${filial.id}/links/${(await comLink()).link.codigo}` }),
      lerComo: async () => (await get('/links').expect(200)).body,
      rotas: [
        { metodo: 'get', caminho: (id) => `/v1/painel/filiais/${id}/qrcode` },
        { metodo: 'get', caminho: (id) => `/v1/painel/filiais/${id}/etiqueta` },
        { metodo: 'patch', caminho: (id) => `/v1/painel/filiais/${id}`, corpo: { ativo: false } },
        { metodo: 'get', caminho: (id) => `/v1/painel/filiais/${id.split('/')[0]}/links` },
        {
          metodo: 'patch',
          caminho: (id) => `/v1/painel/filiais/${id.split('/')[0]}/links`,
          corpo: { ativo: false },
        },
        {
          metodo: 'patch',
          caminho: (id) => `/v1/painel/filiais/${id.split('/')[0]}/links/filial`,
          corpo: { ativo: false },
        },
      ],
    });

    /** O id é "<filial>/produtos/<produto>": as listas e os detalhes trazem o campo link. */
    descreverVazamentoEntreTenants(() => ({ app, tokenA: lojista.token, tokenB }), {
      nome: 'link nas listas',
      criarComo: async () => {
        await ligarCategoria();
        return { id: `${filial.id}/produtos/${(await comLink()).id}` };
      },
      lerComo: async () => [
        (await get('/produtos').expect(200)).body,
        (await get('/categorias').expect(200)).body,
      ],
      rotas: [
        { metodo: 'get', caminho: (id) => `/v1/painel/filiais/${id}` },
        { metodo: 'get', caminho: (id) => `/v1/painel/filiais/${id.split('/')[0]}/produtos` },
        { metodo: 'get', caminho: (id) => `/v1/painel/filiais/${id.split('/')[0]}/categorias` },
      ],
    });

    it('E as listas da filial de B trazem só os links de B', async () => {
      const deA = [(await comLink()).link, await ligarCategoria()];
      const daB = await criarFilial(app, tokenB, { nome: 'Filial de B' });
      const categoriaB = await criarCategoria(app, tokenB, daB.id, 'Mercearia');
      await criarProduto(app, tokenB, daB.id, categoriaB.id, { nome: 'Café 500g', linkAtivo: true });
      const listar = async (rota: string) =>
        (
          await app
            .http()
            .get(`/v1/painel/filiais/${daB.id}/${rota}`)
            .set({ Authorization: `Bearer ${tokenB}` })
            .expect(200)
        ).body.itens as { link: Link | null }[];
      const [produtos, categorias] = [await listar('produtos'), await listar('categorias')];
      expect(produtos[0]!.link!.url).toContain(`/f/${daB.codigoPublico}/`);
      expect(categorias[0]!.link).toBeNull();
      for (const { codigo } of deA) expect(JSON.stringify([produtos, categorias])).not.toContain(codigo);
    });

    it('E o B, na própria filial, não alcança o código de A nem o vê na lista', async () => {
      const { link } = await comLink();
      const daB = await criarFilial(app, tokenB, { nome: 'Filial de B' });
      const base = `/v1/painel/filiais/${daB.id}/links`;
      const comB = { Authorization: `Bearer ${tokenB}` };
      await app.http().get(`${base}/${link.codigo}/qrcode`).set(comB).expect(404);
      await app.http().patch(`${base}/${link.codigo}`).set(comB).send({ ativo: false }).expect(404);
      expect((await app.http().get(base).set(comB).expect(200)).body.itens).toEqual([]);
      expect((await publica(link.codigo, daB.codigoPublico).expect(200)).body).not.toHaveProperty('link');
    });
  });
});
