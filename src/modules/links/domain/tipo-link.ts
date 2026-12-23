import type { LiberacaoDeLinks } from '../../lojistas/domain/funcionalidades';

/** O que um link próprio pode mostrar (RN73). */
export const TIPOS_LINK = ['PRODUTO', 'CATEGORIA'] as const;
export type TipoLink = (typeof TIPOS_LINK)[number];

/** RN72: cada tipo tem a sua liberação. */
export function tipoLiberado(tipo: TipoLink, funcionalidades: LiberacaoDeLinks): boolean {
  return tipo === 'PRODUTO' ? funcionalidades.linkProduto : funcionalidades.linkCategoria;
}
