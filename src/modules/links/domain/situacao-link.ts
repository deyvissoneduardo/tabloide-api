/** Situação do item na lista de QR Codes (RN79). SEM_OFERTAS: categoria sem produto vigente. */
export const SITUACOES_LINK = ['NO_AR', 'AGENDADO', 'VENCIDO', 'EXCLUIDO', 'SEM_OFERTAS'] as const;
export type SituacaoLink = (typeof SITUACOES_LINK)[number];
