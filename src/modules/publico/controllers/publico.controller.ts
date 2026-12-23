import {
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiHeader,
  ApiNoContentResponse,
  ApiNotModifiedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../../../common/decorators/public.decorator';
import { CodigoErro } from '../../../common/errors/codigos-erro';
import { ApiRespostasDeErro } from '../../../common/swagger/respostas.decorator';
import { LimitarRequisicoes } from '../../../common/throttle/limites-de-requisicao';
import { ehAcessoContavel } from '../../acessos/domain/acesso-contavel';
import { ehCliqueContavel, origemDaUrl, origemDoCliqueAceita } from '../../acessos/domain/clique-contavel';
import { RegistroAcessosLinkService } from '../../acessos/services/registro-acessos-link.service';
import { RegistroAcessosService } from '../../acessos/services/registro-acessos.service';
import { RegistroCliquesLojaAppService } from '../../acessos/services/registro-cliques-loja-app.service';
import { RegistroCliquesWhatsappService } from '../../acessos/services/registro-cliques-whatsapp.service';
import { AppConfig } from '../../../config/app.config';
import { ehLojaApp, LOJAS_APP } from '../../lojistas/domain/lojas-app';
import { ifNoneMatchContem } from '../domain/etag';
import { paginaNaoEncontrada, PublicoService } from '../services/publico.service';
import { PaginaPublicaJson } from '../views/pagina-publica.view';

/** RNF02: o navegador reaproveita por 30 s e revalida em segundo plano por até 5 min. */
export const CACHE_CONTROL_PAGINA = 'public, max-age=30, stale-while-revalidate=300';

/** Sem autenticação (RN27). O 404 sai pelo AppExceptionFilter, com cache curto. */
@ApiTags('Página pública')
@Public()
@LimitarRequisicoes('publico')
@Controller('publico')
export class PublicoController {
  /** SEC-5: a única origem de onde o clique conta (a página pública). */
  private readonly origemPublica: string | null;

  constructor(
    private readonly publico: PublicoService,
    private readonly registroAcessos: RegistroAcessosService,
    private readonly registroAcessosLink: RegistroAcessosLinkService,
    private readonly registroCliques: RegistroCliquesWhatsappService,
    private readonly registroCliquesLojaApp: RegistroCliquesLojaAppService,
    config: AppConfig,
  ) {
    this.origemPublica = origemDaUrl(config.publicBaseUrl);
  }

  /** HEAD também é atendido: o Express responde HEAD nas rotas GET. */
  @Get('filiais/:codigo')
  @ApiOperation({ summary: 'Página pública da filial: panfleto vigente e produtos por categoria (RN27)' })
  @ApiParam({ name: 'codigo', description: 'Código público da filial (o mesmo do QR Code)' })
  @ApiHeader({ name: 'If-None-Match', required: false })
  @ApiQuery({
    name: 'origem',
    required: false,
    enum: ['painel'],
    description:
      'painel = o lojista vendo a própria página: o acesso não conta (RN50). Outro valor é ignorado.',
  })
  @ApiQuery({
    name: 'link',
    required: false,
    description:
      'Código do link de um produto ou de uma categoria: a resposta ganha "link" (RN74). Inválido ou desligado é ignorado.',
  })
  @ApiOkResponse({
    type: PaginaPublicaJson,
    headers: {
      ETag: { schema: { type: 'string' } },
      'Cache-Control': { schema: { type: 'string', example: CACHE_CONTROL_PAGINA } },
    },
  })
  @ApiNotModifiedResponse({ description: 'ETag igual ao If-None-Match' })
  @ApiRespostasDeErro(CodigoErro.RECURSO_NAO_ENCONTRADO, CodigoErro.MUITAS_TENTATIVAS)
  async obter(
    @Param('codigo') codigo: string,
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const pagina = await this.publico.obterPagina(codigo);
    const comLink = await this.publico.obterComLink(pagina, req.query.link);
    // RN50: conta 200 e 304; o 404 sai antes por exceção. A gravação nunca rejeita e tem limite de tempo (D5)
    if (
      ehAcessoContavel({ metodo: req.method, userAgent: req.get('user-agent'), origem: req.query.origem })
    ) {
      const { tenantId, filialId, fuso } = pagina;
      // em paralelo: a página espera um limite só (RN77)
      await Promise.all([
        this.registroAcessos.registrar({ tenantId, filialId, fuso }),
        comLink &&
          this.registroAcessosLink.registrar({
            tenantId,
            codigo: comLink.link.codigo,
            tipo: comLink.link.tipo,
          }),
      ]);
    }
    const etag = comLink?.etag ?? pagina.etag;
    res.setHeader('Cache-Control', CACHE_CONTROL_PAGINA);
    res.setHeader('ETag', etag);
    res.setHeader('Vary', 'Accept-Encoding');
    if (ifNoneMatch && ifNoneMatchContem(ifNoneMatch, etag)) {
      res.status(304).end();
      return;
    }
    res.status(200).type('application/json; charset=utf-8');
    // montado por pedido: quem comprime é o middleware
    if (comLink) {
      res.send(comLink.corpo);
      return;
    }
    // gzip pré-comprimido no cache: o middleware de compressão ignora respostas com Content-Encoding
    if (req.acceptsEncodings('gzip', 'identity') === 'gzip') {
      res.setHeader('Content-Encoding', 'gzip');
      res.send(pagina.corpoGzip);
      return;
    }
    res.send(pagina.corpo);
  }

  /**
   * RN64: toque no botão de WhatsApp, enviado por navigator.sendBeacon (corpo ignorado). A filial é
   * resolvida pelo mesmo obterPagina (cache): código inexistente ou lojista inativo dá o mesmo 404
   * do GET (RN35, D8). Existindo, é sempre 204, conte ou não (robô, origem=painel, sem WhatsApp,
   * Origin de outro site, timeout ou erro de gravação), para não revelar nada além do que o GET mostra.
   */
  @Post('filiais/:codigo/cliques-whatsapp')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Conta um clique no botão de WhatsApp da página pública (RN64)' })
  @ApiParam({ name: 'codigo', description: 'Código público da filial (o mesmo do QR Code)' })
  @ApiQuery({
    name: 'origem',
    required: false,
    enum: ['painel'],
    description:
      'painel = o lojista vendo a própria página: o clique não conta (RN50). Outro valor é ignorado.',
  })
  @ApiNoContentResponse({ description: 'Sem corpo, tenha o clique contado ou não' })
  @ApiRespostasDeErro(CodigoErro.RECURSO_NAO_ENCONTRADO, CodigoErro.MUITAS_TENTATIVAS)
  async registrarCliqueWhatsapp(@Param('codigo') codigo: string, @Req() req: Request): Promise<void> {
    const pagina = await this.publico.obterPagina(codigo);
    if (
      pagina.temWhatsapp &&
      origemDoCliqueAceita(req.get('origin'), this.origemPublica) &&
      ehCliqueContavel({ metodo: req.method, userAgent: req.get('user-agent'), origem: req.query.origem })
    ) {
      // nunca rejeita e tem limite de tempo (D10): a função não congela antes de gravar
      await this.registroCliques.registrar({
        tenantId: pagina.tenantId,
        filialId: pagina.filialId,
        fuso: pagina.fuso,
      });
    }
  }

  /**
   * RN70: toque no botão de uma loja de aplicativos, com as regras do clique do WhatsApp. Loja
   * desconhecida dá o mesmo 404; loja sem botão na página responde 204 e não conta.
   */
  @Post('filiais/:codigo/cliques-loja-app/:loja')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Conta um clique no botão de uma loja de aplicativos da página pública (RN70)' })
  @ApiParam({ name: 'codigo', description: 'Código público da filial (o mesmo do QR Code)' })
  @ApiParam({ name: 'loja', enum: LOJAS_APP })
  @ApiQuery({
    name: 'origem',
    required: false,
    enum: ['painel'],
    description:
      'painel = o lojista vendo a própria página: o clique não conta (RN50). Outro valor é ignorado.',
  })
  @ApiNoContentResponse({ description: 'Sem corpo, tenha o clique contado ou não' })
  @ApiRespostasDeErro(CodigoErro.RECURSO_NAO_ENCONTRADO, CodigoErro.MUITAS_TENTATIVAS)
  async registrarCliqueLojaApp(
    @Param('codigo') codigo: string,
    @Param('loja') loja: string,
    @Req() req: Request,
  ): Promise<void> {
    if (!ehLojaApp(loja)) throw paginaNaoEncontrada();
    const pagina = await this.publico.obterPagina(codigo);
    if (
      pagina.lojasApp[loja] &&
      origemDoCliqueAceita(req.get('origin'), this.origemPublica) &&
      ehCliqueContavel({ metodo: req.method, userAgent: req.get('user-agent'), origem: req.query.origem })
    ) {
      await this.registroCliquesLojaApp.registrar({
        loja,
        tenantId: pagina.tenantId,
        filialId: pagina.filialId,
        fuso: pagina.fuso,
      });
    }
  }
}
