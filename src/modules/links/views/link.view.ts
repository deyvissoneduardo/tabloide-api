import { urlPublicaDoLink } from '../../filiais/domain/url-publica';

/** Link ligado de um produto ou de uma categoria. null = sem liberação, nunca ligado ou desligado. */
export class LinkView {
  codigo!: string;
  url!: string;
  /** RN77: total de aberturas do link. */
  acessos!: number;
}

export function linkView(
  link: { codigo: string; acessos: number },
  baseUrlPublica: string,
  codigoFilial: string,
): LinkView {
  return {
    codigo: link.codigo,
    url: urlPublicaDoLink(baseUrlPublica, codigoFilial, link.codigo),
    acessos: link.acessos,
  };
}
