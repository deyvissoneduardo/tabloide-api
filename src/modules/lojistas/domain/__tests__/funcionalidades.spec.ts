import { gerenciaQrCodes, normalizarFuncionalidades, qrCodeDaFilialAtivo } from '../funcionalidades';

describe('Funcionalidade: liberação por lojista (RN67)', () => {
  it.each<[string, unknown, { android: boolean; ios: boolean }]>([
    ['{}', {}, { android: false, ios: false }],
    ['null', null, { android: false, ios: false }],
    ['undefined', undefined, { android: false, ios: false }],
    ['lista', [true], { android: false, ios: false }],
    ['texto', 'lojaAndroid', { android: false, ios: false }],
    ['"true" em texto', { lojaAndroid: 'true' }, { android: false, ios: false }],
    ['1', { lojaIos: 1 }, { android: false, ios: false }],
    ['só a Android', { lojaAndroid: true }, { android: true, ios: false }],
    ['só a iOS', { lojaAndroid: false, lojaIos: true }, { android: false, ios: true }],
    ['chave desconhecida', { consumidores: true, lojaIos: true }, { android: false, ios: true }],
  ])('Dado %s, então só o booleano true libera', (_rotulo, bruto, lojasApp) =>
    expect(normalizarFuncionalidades(bruto)).toMatchObject({ lojasApp }),
  );
});

describe('Funcionalidade: liberação dos links (RN72)', () => {
  it.each<[string, unknown, boolean, boolean]>([
    ['{}', {}, false, false],
    ['null', null, false, false],
    ['"true" em texto', { linkProduto: 'true', linkCategoria: 'true' }, false, false],
    ['só o de produto', { linkProduto: true }, true, false],
    ['só o de categoria', { linkCategoria: true, linkProduto: false }, false, true],
  ])('Dado %s, então só o booleano true libera', (_rotulo, bruto, linkProduto, linkCategoria) =>
    expect(normalizarFuncionalidades(bruto)).toEqual({
      lojasApp: { android: false, ios: false },
      linkProduto,
      linkCategoria,
    }),
  );

  it('E liberar os links não muda as lojas de aplicativos', () =>
    expect(normalizarFuncionalidades({ lojaIos: true, linkProduto: true }).lojasApp).toEqual({
      android: false,
      ios: true,
    }));

  it.each([
    [true, false, false, true],
    [false, false, false, true],
    [false, true, false, false],
    [false, false, true, false],
    [true, true, true, true],
  ])(
    'Dado o QR Code da filial %s, produto %s e categoria %s, então ativo = %s (RN80, RN82)',
    (guardado, linkProduto, linkCategoria, esperado) => {
      expect(qrCodeDaFilialAtivo(guardado, { linkProduto, linkCategoria })).toBe(esperado);
      expect(gerenciaQrCodes({ linkProduto, linkCategoria })).toBe(linkProduto || linkCategoria);
    },
  );
});
