/**
 * Minimização de dados pessoais na auditoria (LGPD, art. 6º, III). `auditoria_alteracoes` só aceita
 * inserção (prova de oferta, RNF07) e não pode ser expurgada; por isso o WhatsApp da filial
 * (dado pessoal quando o lojista é MEI) entra mascarado e a mensagem, só como marcador. O rastro
 * de quem mudou e quando continua.
 */
export const MARCADOR_TEXTO_ALTERADO = 'alterada';

/** `+5511987654321` → `+55119****4321`: DDI, DDD, primeiro dígito e os 4 últimos. */
export function mascararWhatsapp(numero: string): string {
  const partes = /^\+55(\d{2})(\d)(\d+)(\d{4})$/.exec(numero);
  if (!partes) return '*'.repeat(numero.length);
  const [, ddd, primeiro, meio, ultimos] = partes;
  return `+55${ddd}${primeiro}${'*'.repeat(meio!.length)}${ultimos}`;
}

type Sanitizador = (valor: string) => string;

const SANITIZADORES: Readonly<Record<string, Readonly<Record<string, Sanitizador>>>> = {
  FILIAL: {
    whatsapp: mascararWhatsapp,
    whatsappMensagem: () => MARCADOR_TEXTO_ALTERADO,
  },
};

/** Valor como é gravado em valor_anterior/valor_novo; null continua null. */
export function valorParaAuditoria(entidade: string, campo: string, valor: string | null): string | null {
  if (valor === null) return null;
  const sanitizar = SANITIZADORES[entidade]?.[campo];
  return sanitizar ? sanitizar(valor) : valor;
}
