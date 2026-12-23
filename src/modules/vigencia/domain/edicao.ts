import { resolverDataInicio, validarDatas } from './datas';
import { calcularSituacao } from './situacao';
import {
  erro,
  ok,
  type DataISO,
  type DatasInformadas,
  type ItemComVigencia,
  type Periodo,
  type ResultadoValidacao,
} from './vigencia.types';

/**
 * Regras de edição de datas (RN26, RN42). Não verifica sobreposição: isso é da Fase 3.
 * - Excluído: não editável. Vencido: só com `permiteReativar` (produtos; panfletos não).
 * - Vigente: o início não muda (reenviar o mesmo valor é aceito); o limite pode ir até hoje.
 * - Agendado: o início pode mudar; null publica agora.
 * - Vencido reativado: mudar uma das datas abre um período novo, que começa hoje se o início não mudar.
 */
export function validarEdicaoDeDatas(
  atual: ItemComVigencia,
  novas: DatasInformadas,
  hoje: DataISO,
  opcoes: { permiteReativar?: boolean } = {},
): ResultadoValidacao<Periodo> {
  const situacao = calcularSituacao(atual, hoje);
  if (situacao === 'EXCLUIDO' || (situacao === 'VENCIDO' && !opcoes.permiteReativar))
    return erro('ITEM_NAO_EDITAVEL', 'dataInicio');
  if (situacao === 'VENCIDO') return reativar(atual, novas, hoje);

  let inicio = atual.dataInicio;
  if (novas.dataInicio !== undefined) {
    if (situacao === 'VIGENTE') {
      if (novas.dataInicio !== atual.dataInicio) return erro('DATA_INICIO_IMUTAVEL', 'dataInicio');
    } else {
      const resolvido = resolverDataInicio(novas.dataInicio, hoje);
      if (!resolvido.ok) return resolvido;
      inicio = resolvido.valor;
    }
  }

  const limite = novas.dataLimite === undefined ? atual.dataLimite : novas.dataLimite;
  return validarDatas(inicio, limite, hoje);
}

/** Reenviar as mesmas datas mantém o item vencido, para editar só os outros campos. */
function reativar(
  atual: ItemComVigencia,
  novas: DatasInformadas,
  hoje: DataISO,
): ResultadoValidacao<Periodo> {
  const mudouInicio = novas.dataInicio !== undefined && novas.dataInicio !== atual.dataInicio;
  const limite = novas.dataLimite === undefined ? atual.dataLimite : novas.dataLimite;
  if (!mudouInicio && limite === atual.dataLimite) return ok({ inicio: atual.dataInicio, limite });

  const inicio = resolverDataInicio(mudouInicio ? novas.dataInicio : null, hoje);
  if (!inicio.ok) return inicio;
  return validarDatas(inicio.valor, limite, hoje);
}
