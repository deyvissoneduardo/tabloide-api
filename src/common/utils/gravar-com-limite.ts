export type ResultadoGravacao = 'gravado' | 'timeout';

/**
 * Espera a gravação por no máximo `ms` (D5 do painel de acessos, D10 do WhatsApp). Resolve
 * 'gravado' ou 'timeout' e rejeita só se a gravação falhar antes do limite. A query segue no banco
 * depois do estouro; o resultado tardio, inclusive um erro, é descartado sem rejeição solta.
 */
export async function gravarComLimite(gravacao: Promise<unknown>, ms: number): Promise<ResultadoGravacao> {
  let timer: NodeJS.Timeout | undefined;
  const gravado = gravacao.then(() => 'gravado' as const);
  gravado.catch(() => undefined);
  const limite = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), ms);
  });
  try {
    return await Promise.race([gravado, limite]);
  } finally {
    clearTimeout(timer);
  }
}
