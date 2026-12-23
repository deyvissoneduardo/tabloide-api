import type { LojaApp } from './lojas-app';

/** Botões de loja liberados pelo administrador (RN67). */
export type LojasLiberadas = Record<LojaApp, boolean>;

export interface Funcionalidades {
  lojasApp: LojasLiberadas;
  /** Link e QR Code próprios de cada produto (RN72). */
  linkProduto: boolean;
  /** Link e QR Code próprios de cada categoria (RN72). */
  linkCategoria: boolean;
}

/**
 * Lê lojista_ativacoes.funcionalidades como vier: o administrador edita o jsonb à mão (RN04/RN67).
 * Só o booleano true libera; chaves desconhecidas são ignoradas. Nunca lança.
 */
export function normalizarFuncionalidades(bruto: unknown): Funcionalidades {
  const raiz = (typeof bruto === 'object' && bruto !== null ? bruto : {}) as Record<string, unknown>;
  return {
    lojasApp: { android: raiz.lojaAndroid === true, ios: raiz.lojaIos === true },
    linkProduto: raiz.linkProduto === true,
    linkCategoria: raiz.linkCategoria === true,
  };
}

/** As duas chaves de link (RN72). */
export type LiberacaoDeLinks = Pick<Funcionalidades, 'linkProduto' | 'linkCategoria'>;

/** RN82: a página de QR Codes existe com ao menos uma das liberações de link. */
export function gerenciaQrCodes(f: LiberacaoDeLinks): boolean {
  return f.linkProduto || f.linkCategoria;
}

/** RN80/RN82: sem nenhuma liberação, o desligamento guardado é ignorado e a filial fica no ar. */
export function qrCodeDaFilialAtivo(qrcodeAtivo: boolean, f: LiberacaoDeLinks): boolean {
  return qrcodeAtivo || !gerenciaQrCodes(f);
}
