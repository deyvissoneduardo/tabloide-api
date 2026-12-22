import { diasEntre, somarDias, type DataISO } from '../../../common/utils/date-only';
import type { LojasLiberadas } from '../../lojistas/domain/funcionalidades';
import { LOJAS_APP, type LojaApp } from '../../lojistas/domain/lojas-app';
import { MINIMO_ACESSOS_PICO, type Intervalo } from './periodo-relatorio';

export interface FilialDoResumo {
  id: string;
  nome: string;
  excluida: boolean;
}

export interface EntradaResumo {
  intervalo: Intervalo;
  filiais: FilialDoResumo[];
  /** Ignora o filtro de filial: é o ranking (RN54). Acessos (RN50) e cliques no WhatsApp (RN64). */
  totaisPorFilial: ReadonlyMap<string, { acessos: number; cliques: number }>;
  /** `cliques`: cliques no WhatsApp da data (RN65); `cliquesLojasApp`: nas lojas (RN71). */
  porData: ReadonlyArray<{
    data: DataISO;
    total: number;
    cliques: number;
    cliquesLojasApp: Record<LojaApp, number>;
  }>;
  porHora: ReadonlyArray<{ hora: number; total: number }>;
  /** ISODOW: 1 = segunda … 7 = domingo. */
  porDiaSemana: ReadonlyArray<{ diaSemana: number; total: number }>;
  iniciosPanfleto: Array<{ data: DataISO; filialId: string }>;
  /** RN67 */
  lojasLiberadas: LojasLiberadas;
}

export interface ResumoAcessos {
  intervalo: Intervalo;
  total: number;
  /** RN65: respeita o filtro de filial, como o total. */
  cliquesWhatsapp: number;
  /** RN65: % com 1 casa (cliques ÷ acessos); null sem acessos. Pode passar de 100. */
  taxaCliqueWhatsapp: number | null;
  /** RN71: só as lojas liberadas (0 sem cliques); respeita o filtro de filial. */
  cliquesLojasApp: Partial<Record<LojaApp, number>>;
  porFilial: Array<{
    filialId: string;
    nome: string;
    excluida: boolean;
    total: number;
    cliquesWhatsapp: number;
  }>;
  porDia: Array<{ data: DataISO; total: number; cliquesWhatsapp: number }>;
  iniciosPanfleto: Array<{ data: DataISO; filialId: string }>;
  pico: { disponivel: boolean; minimo: number; porHora: number[] | null; porDiaSemana: number[] | null };
}

const porNome = new Intl.Collator('pt-BR', { sensitivity: 'base' });

/** RN65: percentual com 1 casa; sem acessos não há taxa. Não é limitado a 100 (vários cliques por acesso). */
export function taxaDeClique(cliques: number, acessos: number): number | null {
  return acessos === 0 ? null : Math.round((cliques / acessos) * 1000) / 10;
}

/** RN54/RN57/RN65: monta o resumo a partir dos agregados do banco. Puro. */
export function montarResumo(e: EntradaResumo): ResumoAcessos {
  const porDataDoBanco = new Map(e.porData.map((x) => [x.data, x]));
  const porDia = Array.from({ length: diasEntre(e.intervalo.inicio, e.intervalo.fim) + 1 }, (_, i) => {
    const data = somarDias(e.intervalo.inicio, i);
    const doBanco = porDataDoBanco.get(data);
    return { data, total: doBanco?.total ?? 0, cliquesWhatsapp: doBanco?.cliques ?? 0 };
  });
  const total = porDia.reduce((soma, d) => soma + d.total, 0);
  const cliquesWhatsapp = porDia.reduce((soma, d) => soma + d.cliquesWhatsapp, 0);

  const cliquesLojasApp = Object.fromEntries(
    LOJAS_APP.filter((loja) => e.lojasLiberadas[loja]).map((loja) => [
      loja,
      e.porData.reduce((soma, d) => soma + d.cliquesLojasApp[loja], 0),
    ]),
  ) as Partial<Record<LojaApp, number>>;

  // RN57/RN66: excluída só aparece se teve acesso ou clique no período
  const porFilial = e.filiais
    .map((f) => {
      const totais = e.totaisPorFilial.get(f.id);
      return {
        filialId: f.id,
        nome: f.nome,
        excluida: f.excluida,
        total: totais?.acessos ?? 0,
        cliquesWhatsapp: totais?.cliques ?? 0,
      };
    })
    .filter((f) => !f.excluida || f.total > 0 || f.cliquesWhatsapp > 0)
    .sort((a, b) => b.total - a.total || porNome.compare(a.nome, b.nome));

  const disponivel = total >= MINIMO_ACESSOS_PICO;
  const porHora = Array<number>(24).fill(0);
  for (const x of e.porHora) porHora[x.hora] = x.total;
  const porDiaSemana = Array<number>(7).fill(0);
  for (const x of e.porDiaSemana) porDiaSemana[x.diaSemana - 1] = x.total;

  return {
    intervalo: e.intervalo,
    total,
    cliquesWhatsapp,
    taxaCliqueWhatsapp: taxaDeClique(cliquesWhatsapp, total),
    cliquesLojasApp,
    porFilial,
    porDia,
    iniciosPanfleto: e.iniciosPanfleto,
    pico: {
      disponivel,
      minimo: MINIMO_ACESSOS_PICO,
      porHora: disponivel ? porHora : null,
      porDiaSemana: disponivel ? porDiaSemana : null,
    },
  };
}
