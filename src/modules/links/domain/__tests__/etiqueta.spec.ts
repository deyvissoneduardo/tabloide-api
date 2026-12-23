import type { DataISO } from '../../../../common/utils/date-only';
import { montarTextos, quebrarEmLinhas, textoImprimivel, type PrecoDaEtiqueta } from '../etiqueta';

const medir = (t: string) => t.length;
const preco = (dados: Partial<PrecoDaEtiqueta> = {}): PrecoDaEtiqueta => ({
  precoPromocionalCentavos: 1590,
  precoOriginalCentavos: 1990,
  dataInicio: '2026-12-20' as DataISO,
  dataLimite: '2026-12-31' as DataISO,
  agendado: false,
  ...dados,
});

describe('Funcionalidade: textos da etiqueta (RN78)', () => {
  it('Dado sem preço, então nem preço nem validade, e a chamada muda com o tipo', () => {
    expect(montarTextos('PRODUTO', 'Café', null)).toEqual({
      nome: 'Café',
      chamada: ['Aponte a câmera e', 'veja a oferta'],
      preco: null,
      validade: null,
    });
    expect(montarTextos('CATEGORIA', 'Bebidas', null).chamada[1]).toBe('veja as ofertas');
  });

  it.each<[string, Partial<PrecoDaEtiqueta>, string | null, string | null]>([
    ['vigente com limite', {}, 'de R$ 19,90', 'válido até 31/12'],
    ['sem original nem limite', { precoOriginalCentavos: null, dataLimite: null }, null, null],
    ['agendado', { agendado: true }, 'de R$ 19,90', 'a partir de 20/12 - válido até 31/12'],
    ['agendado sem limite', { agendado: true, dataLimite: null }, 'de R$ 19,90', 'a partir de 20/12'],
  ])('Dado preço %s', (_nome, dados, original, validade) => {
    const textos = montarTextos('PRODUTO', 'Café', preco(dados));
    expect(textos.preco).toEqual({ original, promocional: 'R$ 15,90' });
    expect(textos.validade).toBe(validade);
  });
});

describe('Funcionalidade: texto que a fonte do PDF aceita', () => {
  const suportados = new Set([...'Café Torado'].map((c) => c.codePointAt(0)!));

  it.each([
    ['Café 🔥 Torrado', 'Café Torrado'],
    ['Cafe\u0301', 'Café'],
    ['🔥🔥', 'Oferta'],
  ])('Dado "%s", então "%s"', (texto, esperado) =>
    expect(textoImprimivel(texto, suportados, 'Oferta')).toBe(esperado),
  );
});

describe('Funcionalidade: quebra de linhas', () => {
  it.each([
    ['cabe numa linha', 'Café', 10, 3, ['Café']],
    ['quebra nos espaços', 'Café Torrado 500g', 12, 3, ['Café Torrado', '500g']],
    ['parte a palavra longa', 'abcdefghij', 4, 3, ['abcd', 'efgh', 'ij']],
    ['passa do máximo', 'aaaa bbbb cccc', 4, 2, ['aaaa', 'bbb…']],
  ])('Dado que %s', (_nome, texto, largura, maximo, esperado) =>
    expect(quebrarEmLinhas(texto, largura, maximo, medir)).toEqual(esperado),
  );
});
