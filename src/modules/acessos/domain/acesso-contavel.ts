/** Dados da requisição à página pública que decidem se o acesso conta (RN50). */
export interface RequisicaoPublica {
  metodo: string;
  userAgent?: string;
  origem?: unknown;
}

/** Robôs de prévia de link, buscadores, monitores e clientes HTTP de linha de comando. */
export const PADRAO_ROBO =
  /bot|crawler|spider|slurp|facebookexternalhit|whatsapp|telegrambot|discordbot|slackbot|twitterbot|linkedinbot|embedly|preview|headlesschrome|lighthouse|curl|wget|python-requests|axios|node-fetch|go-http-client|okhttp|k6|postman/i;

/**
 * Parte comum a acessos (RN50) e cliques no WhatsApp (RN64): user-agent vazio ou de robô não é
 * pessoa; `origem=painel` é o lojista vendo a própria página. Outro valor de origem é ignorado.
 */
export function ehVisitanteReal(r: Omit<RequisicaoPublica, 'metodo'>): boolean {
  if (r.origem === 'painel') return false;
  const ua = r.userAgent?.trim() ?? '';
  if (ua.length === 0) return false;
  return !PADRAO_ROBO.test(ua);
}

/** RN50: conta um carregamento real da página. HEAD não é carregamento. */
export function ehAcessoContavel(r: RequisicaoPublica): boolean {
  return r.metodo.toUpperCase() === 'GET' && ehVisitanteReal(r);
}
