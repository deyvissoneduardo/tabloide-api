import { ehLojaApp, linkLojaValido, type LojaApp } from '../lojas-app';

const ANDROID = 'https://play.google.com/store/apps/details?id=br.com.loja';
const IOS = 'https://apps.apple.com/br/app/loja/id1234567890';
const comTamanho = (n: number) => ANDROID + 'a'.repeat(n - ANDROID.length);

describe('Funcionalidade: links das lojas oficiais (RN68)', () => {
  it.each<[LojaApp, string]>([
    ['android', ANDROID],
    ['android', `${ANDROID}&hl=pt_BR`],
    ['android', comTamanho(500)],
    ['android', `${ANDROID}&referrer=a/../b`],
    ['ios', IOS],
  ])('Dado %s com %s, então é válido', (loja, link) => expect(linkLojaValido(loja, link)).toBe(true));

  it.each<[string, LojaApp, unknown]>([
    ['http', 'android', ANDROID.replace('https', 'http')],
    ['host parecido', 'android', 'https://play.google.com.golpe.com/store/apps/details?id=x'],
    ['porta', 'android', 'https://play.google.com:8443/store/apps/details?id=x'],
    ['usuário na URL', 'ios', 'https://apps.apple.com@golpe.com/app'],
    ['javascript:', 'ios', 'javascript:alert(1)'],
    ['link da Apple no campo Android', 'android', IOS],
    ['link do Google no campo iOS', 'ios', ANDROID],
    ['outra página do Google Play', 'android', 'https://play.google.com/books'],
    ['".." no caminho', 'android', 'https://play.google.com/store/apps/../../url?q=https://golpe.com'],
    ['".." no fim', 'android', 'https://play.google.com/store/apps/..'],
    ['".." codificado', 'android', 'https://play.google.com/store/apps/%2e%2E/x'],
    ['espaço', 'android', `${ANDROID} x`],
    ['quebra de linha no fim', 'android', `${ANDROID}\n`],
    ['caractere NUL', 'ios', `${IOS}\u0000`],
    ['surrogate isolado', 'android', `${ANDROID}\ud800`],
    ['aspas', 'ios', `${IOS}"onclick`],
    ['501 caracteres', 'android', comTamanho(501)],
    ['vazio', 'ios', ''],
    ['null', 'ios', null],
    ['número', 'ios', 1],
  ])('Dado %s, então é inválido', (_rotulo, loja, link) => expect(linkLojaValido(loja, link)).toBe(false));

  it('E só android e ios são lojas conhecidas', () => {
    expect(['android', 'ios'].every(ehLojaApp)).toBe(true);
    expect(['Android', 'toString', '', undefined].some(ehLojaApp)).toBe(false);
  });
});
