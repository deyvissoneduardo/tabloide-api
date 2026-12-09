/**
 * RN62: texto usado quando a filial não tem mensagem própria (whatsapp_mensagem = NULL).
 * Contrato entre repositórios: o Flutter tem a mesma cópia (front.md F1). Mudar exige mudar os dois.
 */
export const MENSAGEM_WHATSAPP_PADRAO =
  'Olá! Vi as ofertas no tabloide digital e gostaria de mais informações.';

/** RN62: tamanho máximo da mensagem (varchar(500) em filiais.whatsapp_mensagem). */
export const WHATSAPP_MENSAGEM_MAX = 500;

export const MENSAGEM_TAMANHO_WHATSAPP = `A mensagem do WhatsApp deve ter até ${WHATSAPP_MENSAGEM_MAX} caracteres.`;

/** D2: null significa "usar o padrão"; a página pública recebe a mensagem já resolvida. */
export function mensagemWhatsappEfetiva(mensagem: string | null): string {
  return mensagem ?? MENSAGEM_WHATSAPP_PADRAO;
}

/** D4: o número guardado (+55DDDNÚMERO) sem o "+", pronto para https://wa.me/<numero>. */
export function numeroParaWaMe(whatsapp: string): string {
  return whatsapp.replace(/^\+/, '');
}
