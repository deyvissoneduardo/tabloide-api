import { Injectable, Logger } from '@nestjs/common';
import { QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { ClockService } from '../../../common/clock/clock.service';
import { mensagemDeErro } from '../../../common/errors/mensagem-de-erro';
import { MetricasService } from '../../../common/observabilidade/metricas.service';
import { dataEHoraNoFuso } from '../../../common/utils/date-only';
import { gravarComLimite } from '../../../common/utils/gravar-com-limite';
import type { LojaApp } from '../../lojistas/domain/lojas-app';
import type { AcessoAoRegistrar } from './registro-acessos.service';
import { REGISTRO_CLIQUE_TIMEOUT_MS } from './registro-cliques-whatsapp.service';

/** O nome da coluna sai só daqui: o parâmetro da rota nunca entra no SQL. */
const COLUNA_POR_LOJA: Record<LojaApp, string> = {
  android: 'cliques_loja_android',
  ios: 'cliques_loja_ios',
};

/** A mesma linha (filial, data, hora) dos acessos; numa hora sem acesso, cria com quantidade = 0. */
const sqlRegistrarClique = (coluna: string) => `
  INSERT INTO acessos_filial (tenant_id, filial_id, data, hora, quantidade, ${coluna})
  VALUES (:tenantId, :filialId, :data, :hora, 0, 1)
  ON CONFLICT (filial_id, data, hora)
  DO UPDATE SET ${coluna} = acessos_filial.${coluna} + 1`;

export interface CliqueLojaAppAoRegistrar extends AcessoAoRegistrar {
  loja: LojaApp;
}

/**
 * Conta um clique num botão de loja de aplicativos (RN70), no fuso da filial. Como no WhatsApp,
 * nunca rejeita: erro ou estouro de tempo viram métrica e log. O tenantId vem da página montada no
 * servidor, nunca do cliente; nenhum dado do consumidor (RN51).
 */
@Injectable()
export class RegistroCliquesLojaAppService {
  private readonly logger = new Logger(RegistroCliquesLojaAppService.name);

  constructor(
    private readonly sequelize: Sequelize,
    private readonly clock: ClockService,
    private readonly metricas: MetricasService,
  ) {}

  async registrar({ loja, ...clique }: CliqueLojaAppAoRegistrar): Promise<void> {
    try {
      const { data, hora } = dataEHoraNoFuso(clique.fuso, this.clock.agora());
      const gravacao = this.sequelize.query(sqlRegistrarClique(COLUNA_POR_LOJA[loja]), {
        replacements: { tenantId: clique.tenantId, filialId: clique.filialId, data, hora },
        type: QueryTypes.INSERT,
      });
      if ((await gravarComLimite(gravacao, REGISTRO_CLIQUE_TIMEOUT_MS)) === 'timeout') {
        this.metricas.contarFalhaRegistroCliqueLojaApp(loja, 'timeout');
        this.logger.warn({ evento: 'clique_loja_app.registro_timeout', loja, filialId: clique.filialId });
        return;
      }
      this.metricas.contarCliqueLojaAppRegistrado(loja);
    } catch (err) {
      this.metricas.contarFalhaRegistroCliqueLojaApp(loja, 'erro');
      this.logger.warn({
        evento: 'clique_loja_app.registro_falhou',
        loja,
        filialId: clique.filialId,
        erro: mensagemDeErro(err),
      });
    }
  }
}
