import { formatarDiaMes, type DataISO } from '../../../common/utils/date-only';
import { centavosParaReais } from '../../../common/utils/money';
import { normalizarEspacos } from '../../../common/utils/text';
import type { TipoLink } from './tipo-link';

/** O que vai impresso na etiqueta A6 (RN78), já como texto. */
export interface TextosDaEtiqueta {
  nome: string;
  chamada: [string, string];
  /** null = sem preço (padrão). */
  preco: { original: string | null; promocional: string } | null;
  /** Só com preço. */
  validade: string | null;
}

export interface PrecoDaEtiqueta {
  precoPromocionalCentavos: number;
  precoOriginalCentavos: number | null;
  dataInicio: DataISO;
  dataLimite: DataISO | null;
  agendado: boolean;
}

export function montarTextos(tipo: TipoLink, nome: string, preco: PrecoDaEtiqueta | null): TextosDaEtiqueta {
  const validade = preco
    ? [
        ...(preco.agendado ? [`a partir de ${formatarDiaMes(preco.dataInicio)}`] : []),
        ...(preco.dataLimite ? [`válido até ${formatarDiaMes(preco.dataLimite)}`] : []),
      ].join(' - ')
    : '';
  return {
    nome,
    chamada: ['Aponte a câmera e', tipo === 'PRODUTO' ? 'veja a oferta' : 'veja as ofertas'],
    preco: preco && {
      original:
        preco.precoOriginalCentavos === null
          ? null
          : `de R$ ${centavosParaReais(preco.precoOriginalCentavos)}`,
      promocional: `R$ ${centavosParaReais(preco.precoPromocionalCentavos)}`,
    },
    validade: validade || null,
  };
}

/**
 * A fonte padrão do PDF não tem emoji nem símbolos fora do WinAnsi, e o pdf-lib lança erro com eles:
 * saem do texto. O NFC junta letra e acento separados, que a fonte só tem compostos.
 */
export function textoImprimivel(texto: string, suportados: ReadonlySet<number>, reserva: string): string {
  const limpo = [...normalizarEspacos(texto.normalize('NFC'))]
    .filter((c) => suportados.has(c.codePointAt(0)!))
    .join('');
  return normalizarEspacos(limpo) || reserva;
}

/** Quebra em até `maximo` linhas que cabem na largura; o que sobra vira "…". Palavra longa é partida. */
export function quebrarEmLinhas(
  texto: string,
  largura: number,
  maximo: number,
  medir: (t: string) => number,
): string[] {
  const linhas: string[] = [];
  let atual = '';
  for (let palavra of texto.split(' ')) {
    if (atual !== '' && medir(`${atual} ${palavra}`) <= largura) {
      atual = `${atual} ${palavra}`;
      continue;
    }
    if (atual !== '') linhas.push(atual);
    while (medir(palavra) > largura) {
      let corte = palavra.length - 1;
      while (corte > 1 && medir(palavra.slice(0, corte)) > largura) corte -= 1;
      linhas.push(palavra.slice(0, corte));
      palavra = palavra.slice(corte);
    }
    atual = palavra;
  }
  linhas.push(atual);
  if (linhas.length <= maximo) return linhas;

  let ultima = linhas[maximo - 1]!;
  while (ultima !== '' && medir(`${ultima}…`) > largura) ultima = ultima.slice(0, -1);
  return [...linhas.slice(0, maximo - 1), `${ultima.trimEnd()}…`];
}
