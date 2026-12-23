import type { TipoLink } from '../../links/domain/tipo-link';
import { agruparPorCategoria, type CategoriaDaPagina, type ProdutoRow } from './montar-pagina';

/** O item de um link aberto. Fora do ar, não diz o motivo nem o nome (RN75). */
export type LinkDaPagina =
  | { tipo: TipoLink; disponivel: true; categorias: CategoriaDaPagina[] }
  | { tipo: TipoLink; disponivel: false };

/**
 * RN74/RN75: só o produto, ou só os produtos da categoria, dentre os vigentes da filial. Agendado,
 * vencido, excluído e categoria sem oferta caem no mesmo lugar: nada entre os vigentes.
 */
export function montarLink(
  link: { tipo: TipoLink; itemId: string },
  vigentes: readonly ProdutoRow[],
): LinkDaPagina {
  const { tipo, itemId } = link;
  const produtos = vigentes.filter((p) => (tipo === 'PRODUTO' ? p.id : p.categoria.id) === itemId);
  if (produtos.length === 0) return { tipo, disponivel: false };
  return { tipo, disponivel: true, categorias: agruparPorCategoria(produtos) };
}
