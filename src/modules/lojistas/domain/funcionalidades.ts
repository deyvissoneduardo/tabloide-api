import type { LojaApp } from './lojas-app';

/** Botões de loja liberados pelo administrador (RN67). */
export type LojasLiberadas = Record<LojaApp, boolean>;

export interface Funcionalidades {
  lojasApp: LojasLiberadas;
}

/**
 * Lê lojista_ativacoes.funcionalidades como vier: o administrador edita o jsonb à mão (RN04/RN67).
 * Só o booleano true libera; chaves desconhecidas são ignoradas. Nunca lança.
 */
export function normalizarFuncionalidades(bruto: unknown): Funcionalidades {
  const raiz = (typeof bruto === 'object' && bruto !== null ? bruto : {}) as Record<string, unknown>;
  return { lojasApp: { android: raiz.lojaAndroid === true, ios: raiz.lojaIos === true } };
}
