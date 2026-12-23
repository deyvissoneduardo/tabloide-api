import { gzipSync } from 'node:zlib';
import type { INestApplication } from '@nestjs/common';
import { criarAppDeController } from '../../../../test/helpers/app-de-controller';
import { RegistroAcessosLinkService } from '../../acessos/services/registro-acessos-link.service';
import { RegistroAcessosService } from '../../acessos/services/registro-acessos.service';
import { AppConfig } from '../../../config/app.config';
import { RegistroCliquesLojaAppService } from '../../acessos/services/registro-cliques-loja-app.service';
import { RegistroCliquesWhatsappService } from '../../acessos/services/registro-cliques-whatsapp.service';
import { PublicoController } from '../controllers/publico.controller';
import { paginaNaoEncontrada, PublicoService } from '../services/publico.service';

describe('Funcionalidade: Respostas HTTP da página pública', () => {
  const publico = { obterPagina: jest.fn(), obterComLink: jest.fn() };
  const registroAcessos = { registrar: jest.fn() };
  const registroAcessosLink = { registrar: jest.fn() };
  const registroCliques = { registrar: jest.fn() };
  const registroCliquesLojaApp = { registrar: jest.fn() };
  let app: INestApplication;
  let http: Awaited<ReturnType<typeof criarAppDeController>>['http'];

  beforeAll(async () => {
    ({ app, http } = await criarAppDeController({
      controllers: [PublicoController],
      providers: [
        { provide: PublicoService, useValue: publico },
        { provide: RegistroAcessosService, useValue: registroAcessos },
        { provide: RegistroAcessosLinkService, useValue: registroAcessosLink },
        { provide: RegistroCliquesWhatsappService, useValue: registroCliques },
        { provide: RegistroCliquesLojaAppService, useValue: registroCliquesLojaApp },
        { provide: AppConfig, useValue: { publicBaseUrl: 'https://tabloide.app' } },
      ],
    }));
  });
  beforeEach(() => {
    jest.resetAllMocks();
    publico.obterPagina.mockResolvedValue({
      corpo: '{"a":1}',
      corpoGzip: gzipSync('{"a":1}'),
      etag: 'W/"abc"',
      tenantId: 't1',
      filialId: 'f1',
      fuso: 'America/Sao_Paulo',
      temWhatsapp: true,
      lojasApp: { android: true, ios: false },
    });
    publico.obterComLink.mockResolvedValue(null);
    registroAcessos.registrar.mockResolvedValue(undefined);
    registroCliques.registrar.mockResolvedValue(undefined);
  });
  afterAll(() => app.close());

  const get = () => http().get('/v1/publico/filiais/k7Qm2xPa');

  describe('Cenário: 200 com corpo pré-serializado e headers de cache', () => {
    it('Então o corpo é exatamente o recebido do service', async () => {
      const r = await get();
      expect(r.status).toBe(200);
      expect(r.text).toBe('{"a":1}');
      expect(r.headers['cache-control']).toBe('public, max-age=30, stale-while-revalidate=300');
      expect(r.headers.etag).toBe('W/"abc"');
      expect(r.headers['content-type']).toBe('application/json; charset=utf-8');
      expect(publico.obterPagina).toHaveBeenCalledWith('k7Qm2xPa');
    });
  });

  describe('Cenário: gzip pré-comprimido conforme o Accept-Encoding', () => {
    it('Então com gzip vai o buffer do cache e sem gzip vai o texto', async () => {
      const comGzip = await get().set('Accept-Encoding', 'gzip');
      expect(comGzip.headers['content-encoding']).toBe('gzip');
      expect(comGzip.headers.vary).toContain('Accept-Encoding');
      expect(comGzip.text).toBe('{"a":1}');
      const semGzip = await get().set('Accept-Encoding', 'identity');
      expect(semGzip.headers['content-encoding']).toBeUndefined();
      expect(semGzip.text).toBe('{"a":1}');
    });
  });

  describe('Esquema do Cenário: If-None-Match', () => {
    it.each([
      ['W/"abc"', 304],
      ['"abc"', 304],
      ['W/"xyz", W/"abc"', 304],
      ['*', 304],
      ['W/"xyz"', 200],
    ])('Dado "%s", então %i', async (inm, status) =>
      expect((await get().set('If-None-Match', inm)).status).toBe(status),
    );
  });

  describe('Cenário: 304 sem corpo', () => {
    it('Então corpo vazio com ETag e Cache-Control', async () => {
      const r = await get().set('If-None-Match', 'W/"abc"');
      expect(r.text).toBe('');
      expect(r.headers.etag).toBe('W/"abc"');
      expect(r.headers['cache-control']).toBeDefined();
    });
  });

  describe('Cenário: 404 com cache curto', () => {
    it('Então "Página não encontrada." com max-age=10', async () => {
      publico.obterPagina.mockRejectedValue(paginaNaoEncontrada());
      const r = await get();
      expect(r.status).toBe(404);
      expect(r.body).toEqual({
        erro: { codigo: 'RECURSO_NAO_ENCONTRADO', mensagem: 'Página não encontrada.' },
      });
      expect(r.headers['cache-control']).toBe('public, max-age=10');
    });
  });

  describe('Cenário: rota pública não exige autenticação (RN27)', () => {
    it('Então a classe é marcada com @Public()', () =>
      expect(Reflect.getMetadata('isPublic', PublicoController)).toBe(true));
  });

  describe('Funcionalidade: abrir um link de item (RN74–RN77)', () => {
    const NAVEGADOR = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) Safari/604.1';
    const comLink = () => get().query({ link: 'w4Tn9cHb' }).set('User-Agent', NAVEGADOR);
    beforeEach(() =>
      publico.obterComLink.mockResolvedValue({
        link: { codigo: 'w4Tn9cHb', tipo: 'PRODUTO', itemId: 'p1' },
        corpo: '{"a":1,"link":{}}',
        etag: 'W/"link"',
      }),
    );

    it('Então responde o corpo e o ETag do link e conta na filial e no link', async () => {
      const r = await comLink().expect(200);
      expect(r.text).toBe('{"a":1,"link":{}}');
      expect(r.headers.etag).toBe('W/"link"');
      expect(r.headers['content-type']).toBe('application/json; charset=utf-8');
      expect(publico.obterComLink.mock.calls[0][1]).toBe('w4Tn9cHb');
      expect(registroAcessos.registrar).toHaveBeenCalledTimes(1);
      expect(registroAcessosLink.registrar).toHaveBeenCalledWith({
        tenantId: 't1',
        codigo: 'w4Tn9cHb',
        tipo: 'PRODUTO',
      });
    });

    it('E 304 só com o ETag do link', async () => {
      expect((await comLink().set('If-None-Match', 'W/"link"')).status).toBe(304);
      expect((await comLink().set('If-None-Match', 'W/"abc"')).status).toBe(200);
    });

    it('E origem=painel não conta em nenhum dos dois', async () => {
      await comLink().query({ origem: 'painel' }).expect(200);
      expect(registroAcessos.registrar).not.toHaveBeenCalled();
      expect(registroAcessosLink.registrar).not.toHaveBeenCalled();
    });

    it('E link que não vale devolve a página normal e conta só na filial (RN76)', async () => {
      publico.obterComLink.mockResolvedValue(null);
      const r = await comLink().expect(200);
      expect(r.text).toBe('{"a":1}');
      expect(registroAcessos.registrar).toHaveBeenCalledTimes(1);
      expect(registroAcessosLink.registrar).not.toHaveBeenCalled();
    });
  });

  describe('Funcionalidade: contar o acesso (RN50)', () => {
    const NAVEGADOR = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) Safari/604.1';

    it('Dado um navegador, então registra com os dados da página montada', async () => {
      expect((await get().set('User-Agent', NAVEGADOR)).status).toBe(200);
      expect(registroAcessos.registrar).toHaveBeenCalledWith({
        tenantId: 't1',
        filialId: 'f1',
        fuso: 'America/Sao_Paulo',
      });
    });

    it('Dado um 304, então também registra', async () => {
      const r = await get().set('User-Agent', NAVEGADOR).set('If-None-Match', 'W/"abc"');
      expect(r.status).toBe(304);
      expect(registroAcessos.registrar).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['robô', (r: ReturnType<typeof get>) => r.set('User-Agent', 'WhatsApp/2.23')],
      ['sem user-agent', (r: ReturnType<typeof get>) => r.set('User-Agent', '')],
      [
        'origem=painel',
        (r: ReturnType<typeof get>) => r.set('User-Agent', NAVEGADOR).query({ origem: 'painel' }),
      ],
    ])('Dado %s, então responde 200 e não registra', async (_nome, montar) => {
      expect((await montar(get())).status).toBe(200);
      expect(registroAcessos.registrar).not.toHaveBeenCalled();
    });

    it('Dado HEAD, então não registra', async () => {
      expect((await http().head('/v1/publico/filiais/k7Qm2xPa').set('User-Agent', NAVEGADOR)).status).toBe(
        200,
      );
      expect(registroAcessos.registrar).not.toHaveBeenCalled();
    });

    it('Dado origem desconhecida, então registra normalmente', async () => {
      await get().set('User-Agent', NAVEGADOR).query({ origem: 'qr' });
      expect(registroAcessos.registrar).toHaveBeenCalledTimes(1);
    });

    it('Dado 404, então não registra', async () => {
      publico.obterPagina.mockRejectedValue(paginaNaoEncontrada());
      expect((await get().set('User-Agent', NAVEGADOR)).status).toBe(404);
      expect(registroAcessos.registrar).not.toHaveBeenCalled();
    });

    it('Dado o registro demorando, então a resposta sai quando ele resolve (o limite é do service)', async () => {
      let liberar!: () => void;
      registroAcessos.registrar.mockReturnValue(new Promise<void>((r) => (liberar = r)));
      const pendente = get()
        .set('User-Agent', NAVEGADOR)
        .then((r) => r);
      await new Promise((r) => setTimeout(r, 20));
      liberar();
      expect((await pendente).status).toBe(200);
    });
  });

  describe('Funcionalidade: contar o clique no WhatsApp (RN64, D7–D10)', () => {
    const NAVEGADOR = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) Safari/604.1';
    const post = () =>
      http().post('/v1/publico/filiais/k7Qm2xPa/cliques-whatsapp').set('Content-Type', 'text/plain');

    it('Dado um navegador, então 204 sem corpo, no-store, e registra com os dados da página', async () => {
      const r = await post().set('User-Agent', NAVEGADOR).send('');
      expect(r.status).toBe(204);
      expect(r.text).toBe('');
      expect(r.headers['cache-control']).toBe('no-store');
      expect(publico.obterPagina).toHaveBeenCalledWith('k7Qm2xPa');
      expect(registroCliques.registrar).toHaveBeenCalledWith({
        tenantId: 't1',
        filialId: 'f1',
        fuso: 'America/Sao_Paulo',
      });
      expect(registroAcessos.registrar).not.toHaveBeenCalled();
    });

    it('E o corpo é ignorado: um tenantId enviado pelo cliente não é usado', async () => {
      await post()
        .set('User-Agent', NAVEGADOR)
        .set('Content-Type', 'application/json')
        .send({ tenantId: 'outro', filialId: 'outra' })
        .expect(204);
      expect(registroCliques.registrar).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 't1' }));
    });

    it.each([
      ['robô', (r: ReturnType<typeof post>) => r.set('User-Agent', 'WhatsApp/2.0')],
      ['sem user-agent', (r: ReturnType<typeof post>) => r.set('User-Agent', '')],
      [
        'origem=painel',
        (r: ReturnType<typeof post>) => r.set('User-Agent', NAVEGADOR).query({ origem: 'painel' }),
      ],
    ])('Dado %s, então 204 e não registra', async (_nome, montar) => {
      expect((await montar(post())).status).toBe(204);
      expect(registroCliques.registrar).not.toHaveBeenCalled();
    });

    it('Dado Origin da própria página pública, então registra (SEC-5)', async () => {
      await post().set('User-Agent', NAVEGADOR).set('Origin', 'https://tabloide.app').expect(204);
      expect(registroCliques.registrar).toHaveBeenCalledTimes(1);
    });

    it.each(['https://malicioso.com', 'null'])(
      'Dado Origin %s, então 204 e não registra (SEC-5)',
      async (origin) => {
        await post().set('User-Agent', NAVEGADOR).set('Origin', origin).expect(204);
        expect(registroCliques.registrar).not.toHaveBeenCalled();
      },
    );

    it('Dado uma filial sem WhatsApp, então 204 e não registra (D8)', async () => {
      publico.obterPagina.mockResolvedValue({ ...(await publico.obterPagina()), temWhatsapp: false });
      expect((await post().set('User-Agent', NAVEGADOR)).status).toBe(204);
      expect(registroCliques.registrar).not.toHaveBeenCalled();
    });

    it('Dado código inexistente ou lojista inativo, então o mesmo 404 do GET (RN35)', async () => {
      publico.obterPagina.mockRejectedValue(paginaNaoEncontrada());
      const r = await post().set('User-Agent', NAVEGADOR);
      expect(r.status).toBe(404);
      expect(r.body).toEqual({
        erro: { codigo: 'RECURSO_NAO_ENCONTRADO', mensagem: 'Página não encontrada.' },
      });
      expect(registroCliques.registrar).not.toHaveBeenCalled();
    });

    it('Dado GET na rota do clique, então não conta (só POST)', async () => {
      const r = await http()
        .get('/v1/publico/filiais/k7Qm2xPa/cliques-whatsapp')
        .set('User-Agent', NAVEGADOR);
      expect(r.status).toBe(404);
      expect(registroCliques.registrar).not.toHaveBeenCalled();
    });
  });

  describe('Funcionalidade: contar o clique numa loja de aplicativos (RN70)', () => {
    const NAVEGADOR = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) Safari/604.1';
    const post = (loja = 'android') =>
      http().post(`/v1/publico/filiais/k7Qm2xPa/cliques-loja-app/${loja}`).set('User-Agent', NAVEGADOR);

    it('Dado um navegador, então 204, no-store, e registra com a loja e os dados da página', async () => {
      const r = await post().set('Origin', 'https://tabloide.app');
      expect(r.status).toBe(204);
      expect(r.headers['cache-control']).toBe('no-store');
      expect(registroCliquesLojaApp.registrar).toHaveBeenCalledWith({
        loja: 'android',
        tenantId: 't1',
        filialId: 'f1',
        fuso: 'America/Sao_Paulo',
      });
      expect(registroCliques.registrar).not.toHaveBeenCalled();
    });

    it.each([
      ['botão não exibido', () => post('ios')],
      ['robô', () => post().set('User-Agent', 'WhatsApp/2.0')],
      ['origem=painel', () => post().query({ origem: 'painel' })],
      ['Origin de outro site', () => post().set('Origin', 'https://malicioso.com')],
    ])('Dado %s, então 204 e não registra', async (_nome, requisicao) => {
      expect((await requisicao()).status).toBe(204);
      expect(registroCliquesLojaApp.registrar).not.toHaveBeenCalled();
    });

    it.each(['windows', 'Android', 'constructor'])(
      'Dado a loja %s, então o mesmo 404 do GET',
      async (loja) => {
        const r = await post(loja);
        expect(r.status).toBe(404);
        expect(r.body.erro).toEqual({ codigo: 'RECURSO_NAO_ENCONTRADO', mensagem: 'Página não encontrada.' });
        expect(registroCliquesLojaApp.registrar).not.toHaveBeenCalled();
      },
    );

    it('Dado código inexistente, então 404 e não registra', async () => {
      publico.obterPagina.mockRejectedValue(paginaNaoEncontrada());
      expect((await post()).status).toBe(404);
      expect(registroCliquesLojaApp.registrar).not.toHaveBeenCalled();
    });
  });
});
