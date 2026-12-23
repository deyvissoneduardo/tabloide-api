import { Injectable, Logger } from '@nestjs/common';
import { QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { mensagemDeErro } from '../../../common/errors/mensagem-de-erro';
import { MetricasService } from '../../../common/observabilidade/metricas.service';
import { gravarComLimite } from '../../../common/utils/gravar-com-limite';
import type { TipoLink } from '../../links/domain/tipo-link';
import { REGISTRO_ACESSO_TIMEOUT_MS } from './registro-acessos.service';

/** Não mexe em updated_at: abrir o link não é uma edição. */
const SQL_REGISTRAR = `
  UPDATE links_itens SET acessos = acessos + 1
  WHERE codigo = :codigo AND tenant_id = :tenantId`;

export interface AcessoLinkAoRegistrar {
  tenantId: string;
  codigo: string;
  tipo: TipoLink;
}

/**
 * Soma uma abertura no total do link (RN77), sem dado do consumidor (RN51). Como no acesso da filial,
 * nunca rejeita: erro ou estouro de tempo viram métrica e log, e a página responde normalmente.
 */
@Injectable()
export class RegistroAcessosLinkService {
  private readonly logger = new Logger(RegistroAcessosLinkService.name);

  constructor(
    private readonly sequelize: Sequelize,
    private readonly metricas: MetricasService,
  ) {}

  async registrar({ tenantId, codigo, tipo }: AcessoLinkAoRegistrar): Promise<void> {
    try {
      const gravacao = this.sequelize.query(SQL_REGISTRAR, {
        replacements: { tenantId, codigo },
        type: QueryTypes.UPDATE,
      });
      if ((await gravarComLimite(gravacao, REGISTRO_ACESSO_TIMEOUT_MS)) === 'timeout') {
        this.metricas.contarFalhaRegistroAcessoLink(tipo, 'timeout');
        this.logger.warn({ evento: 'acesso_link.registro_timeout', tipo, codigo });
        return;
      }
      this.metricas.contarAcessoLinkRegistrado(tipo);
    } catch (err) {
      this.metricas.contarFalhaRegistroAcessoLink(tipo, 'erro');
      this.logger.warn({ evento: 'acesso_link.registro_falhou', tipo, codigo, erro: mensagemDeErro(err) });
    }
  }
}
