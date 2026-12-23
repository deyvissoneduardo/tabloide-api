import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { Op, QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { AppError } from '../../../common/errors/app.error';
import { CodigoErro } from '../../../common/errors/codigos-erro';
import { naoEncontrado } from '../../../common/errors/errors';
import type { DataISO } from '../../../common/utils/date-only';
import { escaparLike, normalizarParaBusca } from '../../../common/utils/text';
import { AppConfig } from '../../../config/app.config';
import type { Filial } from '../../filiais/models/filial.model';
import { FiliaisService } from '../../filiais/services/filiais.service';
import { gerenciaQrCodes, type LiberacaoDeLinks } from '../../lojistas/domain/funcionalidades';
import { FuncionalidadesService } from '../../lojistas/services/funcionalidades.service';
import { VigenciaService } from '../../vigencia/services/vigencia.service';
import { tipoLiberado } from '../domain/tipo-link';
import type { ListarLinksQueryDto } from '../dtos/listar-links-query.dto';
import { LinkItem } from '../models/link-item.model';
import {
  linkGerenciadoView,
  qrCodeDaFilialView,
  type LinhaLink,
  type LinkGerenciadoView,
  type ListaDeLinksView,
  type LoteDeLinksView,
  type QrCodeDaFilialView,
} from '../views/gerenciar-links.view';
import { linkAtivoDe } from './links.service';

/**
 * Links da filial com o item, inclusive vencido ou excluído (RN79): sem filtro de deleted_at. O hook de
 * tenant não cobre sequelize.query: o tenant_id está explícito nas três tabelas.
 */
const SQL_ORIGEM = `
  FROM links_itens k
  LEFT JOIN produtos p   ON p.id = k.produto_id   AND p.tenant_id = :tenantId
  LEFT JOIN categorias c ON c.id = k.categoria_id AND c.tenant_id = :tenantId
  WHERE k.tenant_id = :tenantId AND k.filial_id = :filialId
    AND ((:linkProduto AND k.produto_id IS NOT NULL) OR (:linkCategoria AND k.categoria_id IS NOT NULL))
    AND (CAST(:codigo AS text) IS NULL OR k.codigo = :codigo)
    AND (CAST(:busca AS text) IS NULL OR COALESCE(c.nome_normalizado, p.nome_normalizado) LIKE :busca)`;

/** As datas repetem calcularSituacao e vigencia/consultas/filtro-situacao.ts. */
const SQL_LISTAR = `
  SELECT k.codigo, k.ativo, k.acessos,
         CASE WHEN k.categoria_id IS NULL THEN 'PRODUTO' ELSE 'CATEGORIA' END AS tipo,
         COALESCE(c.nome, p.nome) AS nome,
         CASE
           WHEN COALESCE(c.deleted_at, p.deleted_at) IS NOT NULL THEN 'EXCLUIDO'
           WHEN k.categoria_id IS NOT NULL THEN
             CASE WHEN EXISTS (
               SELECT 1 FROM produtos v
               WHERE v.categoria_id = k.categoria_id AND v.tenant_id = :tenantId AND v.deleted_at IS NULL
                 AND v.data_inicio <= :hoje AND (v.data_limite IS NULL OR v.data_limite >= :hoje)
             ) THEN 'NO_AR' ELSE 'SEM_OFERTAS' END
           WHEN p.data_inicio > :hoje THEN 'AGENDADO'
           WHEN p.data_limite < :hoje THEN 'VENCIDO'
           ELSE 'NO_AR'
         END AS situacao
  ${SQL_ORIGEM}
  ORDER BY (k.categoria_id IS NULL), (COALESCE(c.deleted_at, p.deleted_at) IS NOT NULL),
           COALESCE(c.nome_normalizado, p.nome_normalizado), k.codigo
  LIMIT :limite OFFSET :deslocamento`;

const SQL_CONTAR = `SELECT count(*)::int AS total ${SQL_ORIGEM}`;

interface FiltroLinks {
  codigo?: string;
  busca?: string;
}

/** Página "QR Codes" do painel (RN79–RN83): lista, liga e desliga; o endereço nunca muda. */
@Injectable()
export class GerenciarLinksService {
  constructor(
    @InjectModel(LinkItem) private readonly linkModel: typeof LinkItem,
    private readonly sequelize: Sequelize,
    private readonly filiais: FiliaisService,
    private readonly funcionalidades: FuncionalidadesService,
    private readonly vigencia: VigenciaService,
    private readonly config: AppConfig,
  ) {}

  async listar(tenantId: string, filialId: string, query: ListarLinksQueryDto): Promise<ListaDeLinksView> {
    const { filial, liberacao } = await this.abrir(tenantId, filialId);
    const filtro = { busca: query.busca };
    const [linhas, [contagem]] = await Promise.all([
      this.consultar(filial, liberacao, filtro, query.porPagina, (query.pagina - 1) * query.porPagina),
      this.sequelize.query<{ total: number }>(SQL_CONTAR, {
        replacements: this.parametros(filial, liberacao, filtro),
        type: QueryTypes.SELECT,
      }),
    ]);
    return {
      filial: this.viewDaFilial(filial, filial.qrcodeAtivo),
      itens: linhas.map((l) => this.viewDoItem(l, filial)),
      total: contagem!.total,
      pagina: query.pagina,
      porPagina: query.porPagina,
    };
  }

  /** RN83: não toca no item; por isso vale também para vencido e excluído. */
  async alterarItem(
    tenantId: string,
    filialId: string,
    codigo: string,
    ativo: boolean,
  ): Promise<LinkGerenciadoView> {
    const { filial, liberacao } = await this.abrir(tenantId, filialId);
    const link = await this.linkModel.findOne({ where: { codigo, tenantId, filialId } });
    if (!link) throw naoEncontrado();
    if (!tipoLiberado(linkAtivoDe(link).tipo, liberacao))
      throw new AppError(CodigoErro.FUNCIONALIDADE_NAO_LIBERADA);
    if (link.ativo !== ativo)
      await this.linkModel.update({ ativo }, { where: { codigo, tenantId, filialId } });
    const [linha] = await this.consultar(filial, liberacao, { codigo }, 1, 0);
    if (!linha) throw naoEncontrado();
    return this.viewDoItem(linha, filial);
  }

  async alterarFilial(tenantId: string, filialId: string, ativo: boolean): Promise<QrCodeDaFilialView> {
    const { filial } = await this.abrir(tenantId, filialId);
    await this.sequelize.transaction((transaction) =>
      this.filiais.definirQrCodeAtivo(tenantId, filialId, ativo, transaction),
    );
    return this.viewDaFilial(filial, ativo);
  }

  /** RN81: o da filial e todos os já criados dos tipos liberados. A filial é travada primeiro. */
  async alterarTodos(tenantId: string, filialId: string, ativo: boolean): Promise<LoteDeLinksView> {
    const { liberacao } = await this.abrir(tenantId, filialId);
    const tipos = [
      ...(liberacao.linkProduto ? [{ produtoId: { [Op.ne]: null } }] : []),
      ...(liberacao.linkCategoria ? [{ categoriaId: { [Op.ne]: null } }] : []),
    ];
    return this.sequelize.transaction(async (transaction) => {
      const mudouFilial = await this.filiais.definirQrCodeAtivo(tenantId, filialId, ativo, transaction);
      const [links] = await this.linkModel.update(
        { ativo },
        { where: { tenantId, filialId, ativo: !ativo, [Op.or]: tipos }, transaction },
      );
      return { alterados: links + (mudouFilial ? 1 : 0) };
    });
  }

  /** Filial de outro lojista é 404 antes de qualquer 403; sem nenhuma liberação a página não existe (RN82). */
  private async abrir(
    tenantId: string,
    filialId: string,
  ): Promise<{ filial: Filial; liberacao: LiberacaoDeLinks }> {
    const filial = await this.filiais.obter(tenantId, filialId);
    const liberacao = await this.funcionalidades.obter(tenantId);
    if (!gerenciaQrCodes(liberacao)) throw new AppError(CodigoErro.FUNCIONALIDADE_NAO_LIBERADA);
    return { filial, liberacao };
  }

  private consultar(
    filial: Filial,
    liberacao: LiberacaoDeLinks,
    filtro: FiltroLinks,
    limite: number,
    deslocamento: number,
  ): Promise<LinhaLink[]> {
    const hoje: DataISO = this.vigencia.hojeDaFilial(filial);
    return this.sequelize.query<LinhaLink>(SQL_LISTAR, {
      replacements: { ...this.parametros(filial, liberacao, filtro), hoje, limite, deslocamento },
      type: QueryTypes.SELECT,
    });
  }

  private parametros(filial: Filial, liberacao: LiberacaoDeLinks, filtro: FiltroLinks) {
    return {
      tenantId: filial.tenantId,
      filialId: filial.id,
      linkProduto: liberacao.linkProduto,
      linkCategoria: liberacao.linkCategoria,
      codigo: filtro.codigo ?? null,
      busca: filtro.busca ? `%${escaparLike(normalizarParaBusca(filtro.busca))}%` : null,
    };
  }

  private viewDaFilial(filial: Filial, ativo: boolean): QrCodeDaFilialView {
    return qrCodeDaFilialView(filial, ativo, this.config.publicBaseUrl);
  }

  private viewDoItem(linha: LinhaLink, filial: Filial): LinkGerenciadoView {
    return linkGerenciadoView(linha, this.config.publicBaseUrl, filial.codigoPublico);
  }
}
