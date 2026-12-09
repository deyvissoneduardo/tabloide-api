import { ehVisitanteReal, type RequisicaoPublica } from './acesso-contavel';

/**
 * RN64/D9: um toque no botão de WhatsApp, enviado por POST (sendBeacon), com as mesmas exclusões
 * dos acessos (RN50). Sem dedupe: cada toque conta.
 */
export function ehCliqueContavel(r: RequisicaoPublica): boolean {
  return r.metodo.toUpperCase() === 'POST' && ehVisitanteReal(r);
}

/** Origem (esquema + host + porta) de uma URL; null se não for URL válida. */
export function origemDaUrl(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/**
 * Só a própria página pública dispara o clique: o header Origin ausente (navegador que não o
 * manda no beacon) ou igual à origem de PUBLIC_BASE_URL. Outro site, inclusive Origin "null",
 * não conta. Não é autenticação (um script pode omitir o header), só corta o abuso pelo navegador.
 */
export function origemDoCliqueAceita(origin: string | undefined, origemPublica: string | null): boolean {
  if (origin === undefined || origin === '') return true;
  return origemPublica !== null && origemDaUrl(origin) === origemPublica;
}
