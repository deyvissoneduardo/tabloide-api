import { Injectable, Logger } from '@nestjs/common';
import { QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { ClockService } from '../../../common/clock/clock.service';
import { mensagemDeErro } from '../../../common/errors/mensagem-de-erro';
import { MetricasService } from '../../../common/observabilidade/metricas.service';
import { dataEHoraNoFuso } from '../../../common/utils/date-only';
import { gravarComLimite } from '../../../common/utils/gravar-com-limite';
import type { AcessoAoRegistrar } from './registro-acessos.service';

/** D10: o POST do clique espera a gravação no máximo isto; depois responde 204 sem ela. */
export const REGISTRO_CLIQUE_TIMEOUT_MS = 250;

/**
 * D6: a mesma linha (filial, data, hora) dos acessos. Um clique numa hora sem acesso cria a linha
 * com quantidade = 0 (CHECK acessos_filial_algum_evento).
 */
const SQL_REGISTRAR_CLIQUE = `
  INSERT INTO acessos_filial (tenant_id, filial_id, data, hora, quantidade, cliques_whatsapp)
  VALUES (:tenantId, :filialId, :data, :hora, 0, 1)
  ON CONFLICT (filial_id, data, hora)
  DO UPDATE SET cliques_whatsapp = acessos_filial.cliques_whatsapp + 1`;

export type CliqueAoRegistrar = AcessoAoRegistrar;

/**
 * Conta um clique no botão de WhatsApp da página pública (RN64), no fuso da filial. Nunca rejeita:
 * erro ou estouro de tempo viram métrica e log, e o POST responde 204 (D10). O tenantId vem da
 * página montada no servidor, nunca do cliente; SQL cru, sem transação; nenhum dado do consumidor.
 */
@Injectable()
export class RegistroCliquesWhatsappService {
  private readonly logger = new Logger(RegistroCliquesWhatsappService.name);

  constructor(
    private readonly sequelize: Sequelize,
    private readonly clock: ClockService,
    private readonly metricas: MetricasService,
  ) {}

  async registrar(clique: CliqueAoRegistrar): Promise<void> {
    try {
      const { data, hora } = dataEHoraNoFuso(clique.fuso, this.clock.agora());
      const gravacao = this.sequelize.query(SQL_REGISTRAR_CLIQUE, {
        replacements: { tenantId: clique.tenantId, filialId: clique.filialId, data, hora },
        type: QueryTypes.INSERT,
      });
      if ((await gravarComLimite(gravacao, REGISTRO_CLIQUE_TIMEOUT_MS)) === 'timeout') {
        this.metricas.contarFalhaRegistroCliqueWhatsapp('timeout');
        this.logger.warn({ evento: 'clique_whatsapp.registro_timeout', filialId: clique.filialId });
        return;
      }
      this.metricas.contarCliqueWhatsappRegistrado();
    } catch (err) {
      this.metricas.contarFalhaRegistroCliqueWhatsapp('erro');
      this.logger.warn({
        evento: 'clique_whatsapp.registro_falhou',
        filialId: clique.filialId,
        erro: mensagemDeErro(err),
      });
    }
  }
}
