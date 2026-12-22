import { normalizarFuncionalidades } from '../funcionalidades';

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
    expect(normalizarFuncionalidades(bruto)).toEqual({ lojasApp }),
  );
});
