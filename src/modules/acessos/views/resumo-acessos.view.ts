import { ApiProperty } from '@nestjs/swagger';
import { ApiDataISO } from '../../../common/swagger/data-iso.decorator';
import type { DataISO } from '../../../common/utils/date-only';
import type { ResumoAcessos } from '../domain/montar-resumo';

export class IntervaloAcessosView {
  @ApiDataISO()
  inicio!: DataISO;
  @ApiDataISO()
  fim!: DataISO;
}

export class AcessosPorFilialView {
  filialId!: string;
  nome!: string;
  /** RN57/RN66: filial excluída aparece só com acessos ou cliques no período. */
  excluida!: boolean;
  total!: number;
  /** RN65: cliques no botão de WhatsApp da filial no período. */
  cliquesWhatsapp!: number;
}

export class AcessosPorDiaView {
  @ApiDataISO()
  data!: DataISO;
  total!: number;
  /** RN65: segunda série do gráfico por dia. */
  cliquesWhatsapp!: number;
}

export class InicioPanfletoView {
  @ApiDataISO()
  data!: DataISO;
  filialId!: string;
}

export class PicoAcessosView {
  /** RN54: total do período ≥ minimo. */
  disponivel!: boolean;
  minimo!: number;
  @ApiProperty({ type: [Number], nullable: true, description: '24 posições, hora local da filial 0–23' })
  porHora!: number[] | null;
  @ApiProperty({ type: [Number], nullable: true, description: '7 posições, de segunda a domingo' })
  porDiaSemana!: number[] | null;
}

/** RN71: cada chave só existe com a loja liberada (0 sem cliques). */
export class CliquesLojasAppView {
  android?: number;
  ios?: number;
}

export class ResumoAcessosView {
  intervalo!: IntervaloAcessosView;
  /** Respeita filialId. */
  total!: number;
  /** RN65: cliques no WhatsApp; respeita filialId, como o total. */
  cliquesWhatsapp!: number;
  /** RN65: % com 1 casa (cliques ÷ acessos); null quando total = 0. Pode passar de 100. */
  @ApiProperty({ type: Number, nullable: true, example: 4.2 })
  taxaCliqueWhatsapp!: number | null;
  /** RN71: cliques nos botões das lojas de aplicativos; respeita filialId. {} sem loja liberada. */
  cliquesLojasApp!: CliquesLojasAppView;
  /** Ranking: ignora filialId. */
  porFilial!: AcessosPorFilialView[];
  /** Um item por data do intervalo, com 0 nos dias sem acesso. */
  porDia!: AcessosPorDiaView[];
  iniciosPanfleto!: InicioPanfletoView[];
  pico!: PicoAcessosView;
}

/** Só os campos do contrato (§3.3; cliques no WhatsApp: plano whatsapp §3.4): sem tenantId nem deletedAt (vira excluida). */
export function resumoAcessosView(r: ResumoAcessos): ResumoAcessosView {
  return {
    intervalo: { inicio: r.intervalo.inicio, fim: r.intervalo.fim },
    total: r.total,
    cliquesWhatsapp: r.cliquesWhatsapp,
    taxaCliqueWhatsapp: r.taxaCliqueWhatsapp,
    cliquesLojasApp: { ...r.cliquesLojasApp },
    porFilial: r.porFilial.map((f) => ({
      filialId: f.filialId,
      nome: f.nome,
      excluida: f.excluida,
      total: f.total,
      cliquesWhatsapp: f.cliquesWhatsapp,
    })),
    porDia: r.porDia.map((d) => ({ data: d.data, total: d.total, cliquesWhatsapp: d.cliquesWhatsapp })),
    iniciosPanfleto: r.iniciosPanfleto.map((i) => ({ data: i.data, filialId: i.filialId })),
    pico: {
      disponivel: r.pico.disponivel,
      minimo: r.pico.minimo,
      porHora: r.pico.porHora,
      porDiaSemana: r.pico.porDiaSemana,
    },
  };
}
