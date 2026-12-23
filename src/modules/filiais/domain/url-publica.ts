/** Endereço da página pública da filial, para onde o QR Code aponta (RN11, RN39). */
export function urlPublicaDaFilial(baseUrl: string, codigoPublico: string): string {
  return `${baseUrl}/f/${codigoPublico}`;
}

/** Endereço do link de um produto ou de uma categoria, dentro da página da filial (RN73, RN74). */
export function urlPublicaDoLink(baseUrl: string, codigoFilial: string, codigoLink: string): string {
  return `${urlPublicaDaFilial(baseUrl, codigoFilial)}/${codigoLink}`;
}
