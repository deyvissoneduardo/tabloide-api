import { gzipSync } from 'node:zlib';
import { Injectable, Logger } from '@nestjs/common';
import { ClockService } from '../../../common/clock/clock.service';
import { AppError } from '../../../common/errors/app.error';
import { CodigoErro } from '../../../common/errors/codigos-erro';
import { mensagemDeErro } from '../../../common/errors/mensagem-de-erro';
import { MetricasService } from '../../../common/observabilidade/metricas.service';
import { hojeNoFuso, segundosAteMeiaNoite } from '../../../common/utils/date-only';
import { gravarComLimite } from '../../../common/utils/gravar-com-limite';
import { LinksService, type LinkAtivo } from '../../links/services/links.service';
import { tipoLiberado } from '../../links/domain/tipo-link';
import {
  gerenciaQrCodes,
  normalizarFuncionalidades,
  qrCodeDaFilialAtivo,
} from '../../lojistas/domain/funcionalidades';
import { StatusLojista } from '../../lojistas/models/status-lojista';
import { MidiaService } from '../../midia/services/midia.service';
import { codigoPublicoValido } from '../domain/codigo-publico';
import { etagFraco } from '../domain/etag';
import { montarLink } from '../domain/montar-link';
import { montarPagina } from '../domain/montar-pagina';
import { linkPublicoView, paginaPublicaView } from '../views/pagina-publica.view';
import { PaginaPublicaCache, type PaginaPublicaPronta } from './pagina-publica.cache';
import { PaginaPublicaQuery } from './pagina-publica.query';

/**
 * O mesmo 404 para formato inválido, inexistente, filial excluída ou com o QR Code desligado (RN80) e
 * lojista não ativo (RN35).
 */
export const paginaNaoEncontrada = () =>
  new AppError(CodigoErro.RECURSO_NAO_ENCONTRADO, 'Página não encontrada.');

/** Espera máxima pela busca do link na rota pública; depois disso, a página normal. */
export const LIMITE_BUSCA_LINK_MS = 250;

/** Resposta de um pedido com ?link válido. */
export interface PaginaComLink {
  link: LinkAtivo;
  corpo: string;
  etag: string;
}

@Injectable()
export class PublicoService {
  private readonly logger = new Logger(PublicoService.name);

  constructor(
    private readonly query: PaginaPublicaQuery,
    private readonly cache: PaginaPublicaCache,
    private readonly midia: MidiaService,
    private readonly clock: ClockService,
    private readonly metricas: MetricasService,
    private readonly links: LinksService,
  ) {}

  /** Página pronta (JSON serializado + ETag) para o código do QR Code (RN27). */
  async obterPagina(codigo: string): Promise<PaginaPublicaPronta> {
    if (!codigoPublicoValido(codigo)) throw paginaNaoEncontrada();
    const agora = this.clock.agora();

    const emCache = this.cache.obter(codigo, agora);
    if (emCache?.tipo === 'negativo') {
      this.metricas.contarCache('negativo');
      throw paginaNaoEncontrada();
    }
    // na virada do dia a entrada antiga vira miss, mesmo antes do TTL
    if (emCache && emCache.pagina.hoje === hojeNoFuso(emCache.pagina.fuso, agora)) {
      this.metricas.contarCache('hit');
      return emCache.pagina;
    }

    // miss = uma ida ao banco; quem pega carona numa carga em andamento conta como hit
    this.metricas.contarCache(this.cache.carregando(codigo) ? 'hit' : 'miss');
    return this.cache.carregarUmaVez(codigo, () => this.carregar(codigo, agora));
  }

  /**
   * RN74–RN76: a página com o item do link, ou null se o link não valer (mal formado, inexistente, de
   * outra filial, desligado ou sem liberação), e aí vale a página normal. O link não fica em cache:
   * ligar e desligar vale na hora e código inventado não ocupa memória. Banco lento ou fora também dá
   * null: o QR Code impresso abre a página em cache em vez de esperar o pool.
   */
  async obterComLink(pagina: PaginaPublicaPronta, codigoLink: unknown): Promise<PaginaComLink | null> {
    if (typeof codigoLink !== 'string' || !codigoPublicoValido(codigoLink)) return null;
    if (!pagina.paraLink) return null;
    const { json: normal, geradoEm, vigentes, liberacao } = pagina.paraLink;
    const link = await this.buscarLink(pagina, codigoLink);
    if (!link || !tipoLiberado(link.tipo, liberacao)) return null;
    const json = {
      ...normal,
      link: linkPublicoView(montarLink(link, vigentes), this.url),
    };
    return {
      link,
      etag: etagFraco(JSON.stringify(json)),
      corpo: JSON.stringify({ ...json, geradoEm }),
    };
  }

  private async buscarLink(pagina: PaginaPublicaPronta, codigo: string): Promise<LinkAtivo | null> {
    try {
      const busca = this.links.obterAtivo(pagina.tenantId, pagina.filialId, codigo);
      if ((await gravarComLimite(busca, LIMITE_BUSCA_LINK_MS)) !== 'timeout') return await busca;
      this.logger.warn({ evento: 'link_publico.busca_timeout', codigo });
    } catch (err) {
      this.logger.warn({ evento: 'link_publico.busca_falhou', codigo, erro: mensagemDeErro(err) });
    }
    return null;
  }

  private readonly url = (caminho: string) => this.midia.urlPublica(caminho) as string;

  private async carregar(codigo: string, agora: Date): Promise<PaginaPublicaPronta> {
    const geracao = this.cache.geracaoAtual(codigo);
    const filial = await this.query.buscarFilialPorCodigo(codigo);
    if (!filial || filial.lojista.status !== StatusLojista.ATIVO) {
      this.cache.gravarNegativo(codigo, geracao, agora);
      throw paginaNaoEncontrada();
    }
    // antes do 404 da filial desligada: religar emite o evento, que só apaga código já indexado
    this.cache.indexar(codigo, filial.tenantId, filial.id);
    const funcionalidades = normalizarFuncionalidades(filial.lojista.funcionalidades);
    if (!qrCodeDaFilialAtivo(filial.qrcodeAtivo, funcionalidades)) {
      this.cache.gravarNegativo(codigo, geracao, agora);
      throw paginaNaoEncontrada();
    }

    const hoje = hojeNoFuso(filial.fusoHorario, agora);
    const [panfleto, produtos] = await Promise.all([
      filial.sePanfleto
        ? this.query.buscarPanfletoVigente(filial.tenantId, filial.id, hoje)
        : Promise.resolve(null),
      this.query.buscarProdutosVigentes(filial.tenantId, filial.id, hoje),
    ]);

    // RN44 + T2: com o panfleto em exibição, a estrutura vai vazia; sem a chave, o panfleto nem é buscado
    const pagina = montarPagina({ filial, panfleto, produtos: panfleto ? [] : produtos });
    const json = paginaPublicaView(pagina, filial.sePanfleto, this.url, hoje);
    // geradoEm fica fora do ETag: recarregar sem mudança de dados mantém o 304
    const etag = etagFraco(JSON.stringify(json));
    const geradoEm = agora.toISOString();
    const corpo = JSON.stringify({ ...json, geradoEm });
    const pronta: PaginaPublicaPronta = {
      corpo,
      corpoGzip: gzipSync(corpo),
      etag,
      hoje,
      fuso: filial.fusoHorario,
      tenantId: filial.tenantId,
      filialId: filial.id,
      temWhatsapp: Boolean(filial.whatsapp),
      lojasApp: { android: 'android' in pagina.lojasApp, ios: 'ios' in pagina.lojasApp },
      paraLink: gerenciaQrCodes(funcionalidades)
        ? { json, geradoEm, vigentes: produtos, liberacao: funcionalidades }
        : null,
    };
    const ttl = Math.max(1, Math.min(this.cache.ttlMaxSeg, segundosAteMeiaNoite(filial.fusoHorario, agora)));
    this.cache.gravar(codigo, pronta, ttl, geracao, agora);
    return pronta;
  }
}
