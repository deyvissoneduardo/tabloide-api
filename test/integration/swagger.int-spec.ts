import { criarApp, type AppDeTeste } from '../helpers/app-de-teste';
import { encerrarBanco, iniciarBanco, type BancoDeTeste } from '../helpers/banco-de-teste';

interface Schema {
  $ref?: string;
  nullable?: boolean;
  properties?: Record<string, Schema>;
  items?: Schema;
  allOf?: Schema[];
  format?: string;
}
interface Operacao {
  parameters?: Array<{ name: string; required: boolean }>;
  security?: Array<Record<string, string[]>>;
  requestBody?: { content: Record<string, { schema: Schema }> };
  responses: Record<string, { content?: Record<string, { examples?: Record<string, unknown> }> }>;
}
interface Spec {
  openapi: string;
  paths: Record<string, Record<string, Operacao>>;
  components: { schemas: Record<string, Schema>; securitySchemes: Record<string, unknown> };
}
interface CamadaExpress {
  route?: { path: string; methods: Record<string, boolean> };
}

/** Campos internos que nenhuma view pode expor (RNF04/RNF05). */
const CAMPOS_INTERNOS = [
  'tenantId',
  'deletedAt',
  'senhaHash',
  'imagemPath',
  'fotoPath',
  'logoPath',
  'nomeNormalizado',
];

function nomesDePropriedades(schema: Schema): string[] {
  const proprias = Object.entries(schema.properties ?? {}).flatMap(([nome, filho]) => [
    nome,
    ...nomesDePropriedades(filho),
  ]);
  const aninhadas = [schema.items, ...(schema.allOf ?? [])].filter((s): s is Schema => !!s);
  return [...proprias, ...aninhadas.flatMap(nomesDePropriedades)];
}

describe('Funcionalidade: Documentação OpenAPI', () => {
  let banco: BancoDeTeste;
  let app: AppDeTeste;
  let spec: Spec;

  beforeAll(async () => {
    banco = await iniciarBanco();
    app = await criarApp(banco.url, { SWAGGER_HABILITADO: 'true' });
    spec = (await app.http().get('/docs-json')).body as Spec;
  });
  afterAll(async () => {
    await app?.fechar();
    await encerrarBanco(banco);
  });

  describe('Cenário: SWAGGER_HABILITADO=true, sem token', () => {
    it('Então /docs-json devolve a spec OpenAPI 3', async () => {
      const resposta = await app.http().get('/docs-json');
      expect(resposta.status).toBe(200);
      expect(resposta.body.openapi).toMatch(/^3\./);
    });

    it('E /docs devolve o Swagger UI', async () => {
      const resposta = await app.http().get('/docs');
      expect(resposta.status).toBe(200);
      expect(resposta.headers['content-type']).toContain('text/html');
    });
  });

  describe('Cenário: cobertura das rotas', () => {
    it('Então toda rota da API, exceto admin, está na spec', () => {
      const camadas = (app.app.getHttpAdapter().getInstance() as { router: { stack: CamadaExpress[] } })
        .router.stack;
      const rotas = camadas
        .filter((c) => c.route?.path.startsWith('/v1/') && !c.route.path.startsWith('/v1/admin'))
        .flatMap((c) =>
          Object.keys(c.route!.methods).map(
            (metodo) => `${metodo} ${c.route!.path.replace(/:(\w+)/g, '{$1}')}`,
          ),
        );
      const documentadas = Object.entries(spec.paths).flatMap(([caminho, operacoes]) =>
        Object.keys(operacoes).map((metodo) => `${metodo} ${caminho}`),
      );

      expect(rotas.length).toBeGreaterThan(30);
      expect(documentadas.sort()).toEqual(rotas.sort());
    });

    it('E as rotas admin ficam fora', () =>
      expect(Object.keys(spec.paths).filter((p) => p.startsWith('/v1/admin'))).toEqual([]));
  });

  describe('Cenário: vazamento de campos internos (RNF04)', () => {
    it.each(CAMPOS_INTERNOS)('Então nenhum schema expõe %s', (campo) => {
      const nomes = Object.values(spec.components.schemas).flatMap(nomesDePropriedades);
      expect(nomes).not.toContain(campo);
    });
  });

  describe('Cenário: segurança', () => {
    it('Então o painel exige o bearer JWT', () =>
      expect(spec.paths['/v1/painel/filiais']!.get!.security).toEqual([{ jwt: [] }]));

    it('E a página pública e o login não exigem', () => {
      expect(spec.paths['/v1/publico/filiais/{codigo}']!.get!.security).toBeUndefined();
      expect(spec.paths['/v1/auth/login']!.post!.security).toBeUndefined();
    });
  });

  describe('Cenário: contrato das rotas', () => {
    it('Então o cadastro de panfleto é multipart com a imagem binária', () => {
      const corpo = spec.paths['/v1/painel/filiais/{filialId}/panfletos']!.post!.requestBody!;
      const [, arquivo] = corpo.content['multipart/form-data']!.schema.allOf!;
      expect(arquivo!.properties!.imagem!.format).toBe('binary');
    });

    it('E as datas de vigência saem como string date', () =>
      expect(spec.components.schemas.PanfletoView!.properties!.dataInicio!.format).toBe('date'));

    it('E pagina e porPagina são opcionais (têm default)', () => {
      const parametros = spec.paths['/v1/painel/filiais']!.get!.parameters!;
      expect(parametros.filter((p) => ['pagina', 'porPagina'].includes(p.name))).toEqual([
        expect.objectContaining({ name: 'pagina', required: false }),
        expect.objectContaining({ name: 'porPagina', required: false }),
      ]);
    });

    it('E o panfleto da página pública referencia o schema e aceita null', () => {
      const panfleto = spec.components.schemas.PaginaPublicaJson!.properties!.panfleto!;
      expect(panfleto.nullable).toBe(true);
      expect(JSON.stringify(panfleto)).toContain('#/components/schemas/PanfletoPublicoJson');
    });

    it('E o 409 do panfleto traz um exemplo por código de erro', () => {
      const conflito = spec.paths['/v1/painel/filiais/{filialId}/panfletos']!.post!.responses['409']!;
      expect(Object.keys(conflito.content!['application/json']!.examples!)).toEqual([
        'PANFLETO_PERIODO_SOBREPOSTO',
        'PANFLETO_ATUAL_SEM_DATA_LIMITE',
      ]);
    });

    it('E a estrutura da filial tem GET e PUT com ESTRUTURA_INVALIDA no 422 (RN45)', () => {
      const rota = spec.paths['/v1/painel/filiais/{filialId}/estrutura']!;
      expect(rota.get).toBeDefined();
      expect(Object.keys(rota.put!.responses['422']!.content!['application/json']!.examples!)).toEqual([
        'ESTRUTURA_INVALIDA',
      ]);
    });

    it('E a identidade expõe sePanfleto e a página pública tem sePanfleto e estrutura (RN44)', () => {
      expect(spec.components.schemas.IdentidadeView!.properties!.sePanfleto).toBeDefined();
      // a chave é por filial: a filial devolve e aceita sePanfleto
      expect(spec.components.schemas.FilialView!.properties!.sePanfleto).toBeDefined();
      expect(spec.components.schemas.EditarFilialDto!.properties!.sePanfleto).toBeDefined();
      expect(spec.components.schemas.CriarFilialDto!.properties!.sePanfleto).toBeDefined();
      const pagina = spec.components.schemas.PaginaPublicaJson!.properties!;
      expect(pagina.sePanfleto).toBeDefined();
      expect(pagina.estrutura).toBeDefined();
      expect(pagina.categorias).toBeUndefined();
    });

    it('E o WhatsApp da filial, o botão na pública, a rota do clique e os cliques no resumo (RN62–RN65)', () => {
      for (const schema of ['FilialView', 'CriarFilialDto', 'EditarFilialDto']) {
        const props = spec.components.schemas[schema]!.properties!;
        expect(props.whatsapp).toBeDefined();
        expect(props.whatsappMensagem).toBeDefined();
      }
      expect(spec.components.schemas.FilialPublicaJson!.properties!.whatsapp).toBeDefined();
      expect(Object.keys(spec.components.schemas.WhatsappPublicoJson!.properties!).sort()).toEqual([
        'mensagem',
        'numero',
      ]);
      const clique = spec.paths['/v1/publico/filiais/{codigo}/cliques-whatsapp']!.post!;
      expect(clique.security).toBeUndefined();
      expect(clique.responses['204']).toBeDefined();
      const resumo = spec.components.schemas.ResumoAcessosView!.properties!;
      expect(resumo.cliquesWhatsapp).toBeDefined();
      expect(resumo.taxaCliqueWhatsapp).toBeDefined();
    });

    it('E as lojas de aplicativos na aparência, na pública, na rota do clique e no resumo (RN67–RN71)', () => {
      const schemas = spec.components.schemas;
      const lojas = (schema: string) => Object.keys(schemas[schema]!.properties!).sort();
      for (const schema of [
        'EditarLojasAppDto',
        'LojasAppView',
        'LojasAppPublicasJson',
        'CliquesLojasAppView',
      ])
        expect(lojas(schema)).toEqual(['android', 'ios']);
      expect(schemas.ConfiguracaoPaginaView!.properties!.lojasApp).toBeDefined();
      expect(schemas.LojistaPublicoJson!.properties!.lojasApp).toBeDefined();
      expect(schemas.ResumoAcessosView!.properties!.cliquesLojasApp).toBeDefined();
      const clique = spec.paths['/v1/publico/filiais/{codigo}/cliques-loja-app/{loja}']!.post!;
      expect(clique.security).toBeUndefined();
      expect(clique.responses['204']).toBeDefined();
    });

    it('E os links: liberação, cadastro, QR Codes e ?link na pública (RN72–RN83)', () => {
      const { schemas } = spec.components;
      expect(Object.keys(schemas.FuncionalidadesView!.properties!).sort()).toEqual([
        'linkCategoria',
        'linkProduto',
      ]);
      for (const dto of ['CriarProdutoDto', 'EditarProdutoDto', 'CriarCategoriaDto'])
        expect(schemas[dto]!.properties!.linkAtivo).toBeDefined();
      for (const view of ['ProdutoView', 'CategoriaView'])
        expect(schemas[view]!.properties!.link!.nullable).toBe(true);
      expect(schemas.FilialView!.properties!.qrCodeAtivo).toBeDefined();
      expect(schemas.EditarFilialDto!.properties!.qrCodeAtivo).toBeUndefined();
      // o endereço nunca é editado (RN79)
      expect(Object.keys(schemas.AlterarLinkDto!.properties!)).toEqual(['ativo']);
      const base = '/v1/painel/filiais/{filialId}/links';
      expect(spec.paths[base]!.get!.security).toEqual([{ jwt: [] }]);
      for (const rota of [base, `${base}/filial`, `${base}/{codigo}`])
        expect(spec.paths[rota]!.patch).toBeDefined();
      for (const rota of ['qrcode', 'etiqueta'])
        expect(spec.paths[`${base}/{codigo}/${rota}`]!.get).toBeDefined();
      expect(schemas.PaginaPublicaJson!.properties!.link).toBeDefined();
      expect(spec.paths['/v1/publico/filiais/{codigo}']!.get!.parameters).toContainEqual(
        expect.objectContaining({ name: 'link', required: false }),
      );
    });

    it('E a aparência da página tem as rotas do painel e o bloco aparencia na pública (RN46–RN48)', () => {
      const rota = spec.paths['/v1/painel/lojista/pagina']!;
      expect(rota.get!.security).toEqual([{ jwt: [] }]);
      expect(rota.patch).toBeDefined();
      for (const imagem of ['logo', 'foto']) {
        const banner = spec.paths[`/v1/painel/lojista/pagina/banner/${imagem}`]!;
        expect(banner.delete).toBeDefined();
        const corpo = banner.put!.requestBody!.content['multipart/form-data']!.schema;
        expect(corpo.properties!.imagem!.format).toBe('binary');
      }
      const aparencia = spec.components.schemas.AparenciaPublicaJson!.properties!;
      expect(Object.keys(spec.components.schemas.CoresPublicasJson!.properties!)).toHaveLength(10);
      expect(aparencia.banner!.nullable).toBe(true);
      expect(JSON.stringify(spec.components.schemas.PaginaPublicaJson!.properties!.aparencia)).toContain(
        '#/components/schemas/AparenciaPublicaJson',
      );
    });

    it('E o panfleto aceita os erros de PDF (RN13)', () => {
      const respostas = spec.paths['/v1/painel/filiais/{filialId}/panfletos']!.post!.responses;
      expect(Object.keys(respostas['422']!.content!['application/json']!.examples!)).toEqual(
        expect.arrayContaining(['PDF_COM_VARIAS_PAGINAS', 'PDF_INVALIDO']),
      );
      expect(Object.keys(respostas['413']!.content!['application/json']!.examples!)).toContain(
        'PDF_MUITO_GRANDE',
      );
    });
  });
});
