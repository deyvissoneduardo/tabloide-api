import { ehCliqueContavel, origemDaUrl, origemDoCliqueAceita } from '../domain/clique-contavel';

const CHROME_ANDROID =
  'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';

describe('Funcionalidade: o que conta como clique no WhatsApp (RN64, D9)', () => {
  describe('Esquema do Cenário: método', () => {
    it.each([
      ['POST', true],
      ['post', true],
      ['GET', false],
      ['HEAD', false],
    ])('Dado %s, então %s', (metodo, esperado) =>
      expect(ehCliqueContavel({ metodo, userAgent: CHROME_ANDROID })).toBe(esperado),
    );
  });

  describe('Esquema do Cenário: as mesmas exclusões dos acessos (RN50)', () => {
    it.each([
      ['WhatsApp', { userAgent: 'WhatsApp/2.0' }, false],
      ['curl', { userAgent: 'curl/8.4.0' }, false],
      ['user-agent vazio', { userAgent: '' }, false],
      ['user-agent ausente', {}, false],
      ['origem=painel', { userAgent: CHROME_ANDROID, origem: 'painel' }, false],
      ['origem desconhecida', { userAgent: CHROME_ANDROID, origem: 'qr' }, true],
    ])('Dado %s, então %s', (_nome, r, esperado) =>
      expect(ehCliqueContavel({ metodo: 'POST', ...r })).toBe(esperado),
    );
  });
});

describe('Funcionalidade: só a página pública dispara o clique (SEC-5)', () => {
  const PUBLICA = 'https://tabloide.app';

  describe('Esquema do Cenário: header Origin', () => {
    it.each([
      ['ausente', undefined, true],
      ['vazio', '', true],
      ['a própria página', 'https://tabloide.app', true],
      ['a própria página com barra', 'https://tabloide.app/', true],
      ['outro site', 'https://malicioso.com', false],
      ['subdomínio parecido', 'https://tabloide.app.malicioso.com', false],
      ['http em vez de https', 'http://tabloide.app', false],
      ['outra porta', 'https://tabloide.app:8443', false],
      ['"null" (sandbox/arquivo local)', 'null', false],
    ])('Dado Origin %s, então %s', (_rotulo, origin, esperado) =>
      expect(origemDoCliqueAceita(origin, PUBLICA)).toBe(esperado),
    );
  });

  describe('Cenário: PUBLIC_BASE_URL inválida', () => {
    it('Então só o clique sem Origin conta', () => {
      expect(origemDaUrl('não é url')).toBeNull();
      expect(origemDoCliqueAceita('https://tabloide.app', null)).toBe(false);
      expect(origemDoCliqueAceita(undefined, null)).toBe(true);
    });
  });

  describe('Cenário: origem de uma URL com caminho', () => {
    it('Então só esquema, host e porta', () =>
      expect(origemDaUrl('http://localhost:5173/f/abc')).toBe('http://localhost:5173'));
  });
});
