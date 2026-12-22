/** Lojas de aplicativos com botão na página pública (RN67–RN70). A ordem é a da resposta. */
export const LOJAS_APP = ['android', 'ios'] as const;

export type LojaApp = (typeof LOJAS_APP)[number];

/** RN68: null = sem link. */
export type LinksLojasApp = Record<LojaApp, string | null>;

export const LIMITE_LINK_LOJA = 500;

/**
 * RN68: só as lojas oficiais. A "/" logo depois do host barra porta, usuário na URL e domínios
 * parecidos (play.google.com.golpe.com).
 * No Android, segmento "." ou ".." no caminho (também como %2e) é recusado: sairia de /store/apps/.
 * Caractere de controle também: o jsonb do Postgres não aceita NUL.
 */
export const REGEX_LINK_LOJA: Record<LojaApp, RegExp> = {
  android:
    /^https:\/\/play\.google\.com(?![^?#]*\/(?:\.|%2[eE]){1,2}(?:[/?#]|$))\/store\/apps\/[^\s"<>\\\p{Cc}\p{Cs}]+$/u,
  ios: /^https:\/\/apps\.apple\.com\/[^\s"<>\\\p{Cc}\p{Cs}]+$/u,
};

export function ehLojaApp(valor: unknown): valor is LojaApp {
  return (LOJAS_APP as readonly unknown[]).includes(valor);
}

export function linkLojaValido(loja: LojaApp, valor: unknown): valor is string {
  return typeof valor === 'string' && valor.length <= LIMITE_LINK_LOJA && REGEX_LINK_LOJA[loja].test(valor);
}
