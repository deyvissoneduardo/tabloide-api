import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { QueryTypes, UniqueConstraintError, type Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { ClockService } from '../../../common/clock/clock.service';
import { AppError } from '../../../common/errors/app.error';
import { CodigoErro } from '../../../common/errors/codigos-erro';
import { naoEncontrado } from '../../../common/errors/errors';
import { AppConfig } from '../../../config/app.config';
import { urlPublicaDoLink } from '../../filiais/domain/url-publica';
import type { Filial } from '../../filiais/models/filial.model';
import { FiliaisService } from '../../filiais/services/filiais.service';
import {
  GERADOR_CODIGO_PUBLICO,
  type GeradorCodigoPublico,
} from '../../filiais/services/gerador-codigo-publico';
import { FuncionalidadesService } from '../../lojistas/services/funcionalidades.service';
import { tipoLiberado, type TipoLink } from '../domain/tipo-link';
import { LinkItem } from '../models/link-item.model';
import { linkView, type LinkView } from '../views/link.view';

export const MAX_TENTATIVAS_CODIGO_LINK = 5;
const CONSTRAINT_CODIGO = 'links_itens_pkey';

/** O nome da coluna sai só daqui: nada do cliente entra no SQL. */
const COLUNA_POR_TIPO = { PRODUTO: 'produto_id', CATEGORIA: 'categoria_id' } as const;
const ATRIBUTO_POR_TIPO = { PRODUTO: 'produtoId', CATEGORIA: 'categoriaId' } as const;

/**
 * Cria ou religa num comando só: dois aparelhos ligando juntos caem no UNIQUE do item, e o código que
 * já existe é mantido (RN73).
 */
const sqlLigar = (coluna: string) => `
  INSERT INTO links_itens (codigo, tenant_id, filial_id, ${coluna}, created_at, updated_at)
  VALUES (:codigo, :tenantId, :filialId, :itemId, :agora, :agora)
  ON CONFLICT (${coluna})
  DO UPDATE SET ativo = true, updated_at = :agora
  WHERE links_itens.tenant_id = :tenantId AND NOT links_itens.ativo`;

export interface ItemDoLink {
  tipo: TipoLink;
  id: string;
  filialId: string;
}

export interface LinkAtivo {
  codigo: string;
  tipo: TipoLink;
  itemId: string;
}

function ehColisaoDeCodigo(err: unknown): boolean {
  if (!(err instanceof UniqueConstraintError)) return false;
  return (err.parent as { constraint?: string } | undefined)?.constraint === CONSTRAINT_CODIGO;
}

export const linkAtivoDe = (link: LinkItem): LinkAtivo =>
  link.produtoId !== null
    ? { codigo: link.codigo, tipo: 'PRODUTO', itemId: link.produtoId }
    : { codigo: link.codigo, tipo: 'CATEGORIA', itemId: link.categoriaId as string };

/** Link próprio de produto e de categoria (RN72, RN73). Usado pelos cadastros e pela página pública. */
@Injectable()
export class LinksService {
  private readonly logger = new Logger(LinksService.name);

  constructor(
    @InjectModel(LinkItem) private readonly linkModel: typeof LinkItem,
    private readonly sequelize: Sequelize,
    @Inject(GERADOR_CODIGO_PUBLICO) private readonly gerador: GeradorCodigoPublico,
    private readonly filiais: FiliaisService,
    private readonly funcionalidades: FuncionalidadesService,
    private readonly clock: ClockService,
    private readonly config: AppConfig,
  ) {}

  /** RN72: chamado antes de gravar qualquer coisa, sempre que linkAtivo vier, até com false. */
  async exigirLiberacao(tenantId: string, tipo: TipoLink): Promise<void> {
    if (!tipoLiberado(tipo, await this.funcionalidades.obter(tenantId)))
      throw new AppError(CodigoErro.FUNCIONALIDADE_NAO_LIBERADA);
  }

  /** Liga (criando o código na primeira vez) ou desliga. Desligar o que nunca existiu não faz nada. */
  async definir(tenantId: string, item: ItemDoLink, ativo: boolean, transaction: Transaction): Promise<void> {
    if (ativo) return this.ligar(tenantId, item, transaction);
    await this.linkModel.update(
      { ativo: false },
      { where: { tenantId, [ATRIBUTO_POR_TIPO[item.tipo]]: item.id, ativo: true }, transaction },
    );
  }

  /** Só o link ligado da filial e do tenant; a liberação é conferida por quem chama. */
  async obterAtivo(tenantId: string, filialId: string, codigo: string): Promise<LinkAtivo | null> {
    const link = await this.linkModel.findOne({ where: { codigo, tenantId, filialId, ativo: true } });
    return link && linkAtivoDe(link);
  }

  /** QR Code e etiqueta do painel: 404 se não for um link ligado desta filial, 403 sem a liberação. */
  async obterParaImprimir(
    tenantId: string,
    filialId: string,
    codigo: string,
  ): Promise<{ filial: Filial; link: LinkAtivo; url: string }> {
    const filial = await this.filiais.obter(tenantId, filialId);
    const link = await this.obterAtivo(tenantId, filialId, codigo);
    if (!link) throw naoEncontrado();
    await this.exigirLiberacao(tenantId, link.tipo);
    return { filial, link, url: urlPublicaDoLink(this.config.publicBaseUrl, filial.codigoPublico, codigo) };
  }

  /** Links ligados dos itens, por id do item, numa consulta só (sem N+1 nas listas). */
  async porItens(
    tenantId: string,
    filial: { codigoPublico: string },
    tipo: TipoLink,
    ids: string[],
    transaction?: Transaction,
  ): Promise<Map<string, LinkView>> {
    if (ids.length === 0) return new Map();
    if (!tipoLiberado(tipo, await this.funcionalidades.obter(tenantId, transaction))) return new Map();
    const links = await this.linkModel.findAll({
      where: { tenantId, [ATRIBUTO_POR_TIPO[tipo]]: ids, ativo: true },
      transaction,
    });
    return new Map(
      links.map((l) => [linkAtivoDe(l).itemId, linkView(l, this.config.publicBaseUrl, filial.codigoPublico)]),
    );
  }

  private async ligar(tenantId: string, item: ItemDoLink, transaction: Transaction): Promise<void> {
    for (let tentativa = 1; tentativa <= MAX_TENTATIVAS_CODIGO_LINK; tentativa += 1) {
      try {
        // savepoint: uma colisão de código não aborta a transação do cadastro
        await this.sequelize.transaction({ transaction }, (savepoint) =>
          this.sequelize.query(sqlLigar(COLUNA_POR_TIPO[item.tipo]), {
            replacements: {
              codigo: this.gerador.gerar(),
              tenantId,
              filialId: item.filialId,
              itemId: item.id,
              agora: this.clock.agora(),
            },
            type: QueryTypes.INSERT,
            transaction: savepoint,
          }),
        );
        return;
      } catch (err) {
        if (!ehColisaoDeCodigo(err)) throw err;
        this.logger.warn({ evento: 'link.codigo_colidiu', tentativa });
      }
    }
    this.logger.error({ evento: 'link.codigo_esgotado', tentativas: MAX_TENTATIVAS_CODIGO_LINK });
    throw new Error('falha ao gerar código de link único');
  }
}
