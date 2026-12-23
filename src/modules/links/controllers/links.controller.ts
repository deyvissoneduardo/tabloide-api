import { Body, Controller, Get, HttpStatus, Param, Patch, Query, Req, Res } from '@nestjs/common';
import {
  ApiHeader,
  ApiNotModifiedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProduces,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { TenantId } from '../../../common/decorators/tenant-id.decorator';
import { CodigoErro } from '../../../common/errors/codigos-erro';
import { ParseUuidOu404Pipe } from '../../../common/pipes/parse-uuid-ou-404.pipe';
import { ApiParamUuid } from '../../../common/swagger/parametros.decorator';
import { ApiPainel, ApiRespostasDeErro } from '../../../common/swagger/respostas.decorator';
import { responderQrCode } from '../../filiais/controllers/responder-qrcode';
import { QrCodeQueryDto } from '../../filiais/dtos/qrcode-query.dto';
import { QrCodeService } from '../../filiais/services/qrcode.service';
import { AlterarLinkDto } from '../dtos/alterar-link.dto';
import { EtiquetaQueryDto } from '../dtos/etiqueta-query.dto';
import { ListarLinksQueryDto } from '../dtos/listar-links-query.dto';
import { EtiquetaService } from '../services/etiqueta.service';
import { GerenciarLinksService } from '../services/gerenciar-links.service';
import { LinksService } from '../services/links.service';
import type {
  LinkGerenciadoView,
  ListaDeLinksView,
  LoteDeLinksView,
  QrCodeDaFilialView,
} from '../views/gerenciar-links.view';

/** QR Codes da filial: o dela e os de produtos e categorias (RN78–RN83). O endereço nunca é editado. */
@ApiPainel('QR Codes')
@ApiParamUuid('filialId')
@Controller('painel/filiais/:filialId/links')
export class LinksController {
  constructor(
    private readonly gerenciar: GerenciarLinksService,
    private readonly links: LinksService,
    private readonly etiquetas: EtiquetaService,
    private readonly qrCode: QrCodeService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Lista o QR Code da filial e os de produtos e categorias já criados (RN79)' })
  @ApiRespostasDeErro(
    CodigoErro.VALIDACAO_INVALIDA,
    CodigoErro.FUNCIONALIDADE_NAO_LIBERADA,
    CodigoErro.RECURSO_NAO_ENCONTRADO,
  )
  listar(
    @TenantId() tenantId: string,
    @Param('filialId', ParseUuidOu404Pipe) filialId: string,
    @Query() query: ListarLinksQueryDto,
  ): Promise<ListaDeLinksView> {
    return this.gerenciar.listar(tenantId, filialId, query);
  }

  @Patch()
  @ApiOperation({ summary: 'Liga ou desliga todos os QR Codes da filial, inclusive o dela (RN81)' })
  @ApiRespostasDeErro(
    CodigoErro.VALIDACAO_INVALIDA,
    CodigoErro.FUNCIONALIDADE_NAO_LIBERADA,
    CodigoErro.LOJISTA_DESATIVADO,
    CodigoErro.RECURSO_NAO_ENCONTRADO,
  )
  alterarTodos(
    @TenantId() tenantId: string,
    @Param('filialId', ParseUuidOu404Pipe) filialId: string,
    @Body() dto: AlterarLinkDto,
  ): Promise<LoteDeLinksView> {
    return this.gerenciar.alterarTodos(tenantId, filialId, dto.ativo);
  }

  /** Antes de ":codigo". Não colide: os códigos têm 8 caracteres. */
  @Patch('filial')
  @ApiOperation({ summary: 'Liga ou desliga o QR Code da filial; desligado, a página sai do ar (RN80)' })
  @ApiRespostasDeErro(
    CodigoErro.VALIDACAO_INVALIDA,
    CodigoErro.FUNCIONALIDADE_NAO_LIBERADA,
    CodigoErro.LOJISTA_DESATIVADO,
    CodigoErro.RECURSO_NAO_ENCONTRADO,
  )
  alterarFilial(
    @TenantId() tenantId: string,
    @Param('filialId', ParseUuidOu404Pipe) filialId: string,
    @Body() dto: AlterarLinkDto,
  ): Promise<QrCodeDaFilialView> {
    return this.gerenciar.alterarFilial(tenantId, filialId, dto.ativo);
  }

  @Patch(':codigo')
  @ApiOperation({ summary: 'Liga ou desliga um link, inclusive de item vencido ou excluído (RN79, RN83)' })
  @ApiParam({ name: 'codigo', description: 'Código do link' })
  @ApiRespostasDeErro(
    CodigoErro.VALIDACAO_INVALIDA,
    CodigoErro.FUNCIONALIDADE_NAO_LIBERADA,
    CodigoErro.LOJISTA_DESATIVADO,
    CodigoErro.RECURSO_NAO_ENCONTRADO,
  )
  alterarItem(
    @TenantId() tenantId: string,
    @Param('filialId', ParseUuidOu404Pipe) filialId: string,
    @Param('codigo') codigo: string,
    @Body() dto: AlterarLinkDto,
  ): Promise<LinkGerenciadoView> {
    return this.gerenciar.alterarItem(tenantId, filialId, codigo, dto.ativo);
  }

  @Get(':codigo/qrcode')
  @ApiOperation({ summary: 'QR Code do link de um produto ou de uma categoria (RN78)' })
  @ApiParam({ name: 'codigo', description: 'Código do link' })
  @ApiHeader({ name: 'If-None-Match', required: false })
  @ApiProduces('image/png', 'image/svg+xml')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  @ApiNotModifiedResponse({ description: 'ETag igual ao If-None-Match' })
  @ApiRespostasDeErro(
    CodigoErro.VALIDACAO_INVALIDA,
    CodigoErro.FUNCIONALIDADE_NAO_LIBERADA,
    CodigoErro.RECURSO_NAO_ENCONTRADO,
  )
  async qrcode(
    @TenantId() tenantId: string,
    @Param('filialId', ParseUuidOu404Pipe) filialId: string,
    @Param('codigo') codigo: string,
    @Query() query: QrCodeQueryDto,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const { url } = await this.links.obterParaImprimir(tenantId, filialId, codigo);
    await responderQrCode(this.qrCode, url, codigo, query, req, res);
  }

  @Get(':codigo/etiqueta')
  @ApiOperation({ summary: 'Etiqueta A6 em PDF com o QR Code do link; o preço é opcional (RN78)' })
  @ApiParam({ name: 'codigo', description: 'Código do link' })
  @ApiProduces('application/pdf')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  @ApiRespostasDeErro(
    CodigoErro.VALIDACAO_INVALIDA,
    CodigoErro.FUNCIONALIDADE_NAO_LIBERADA,
    CodigoErro.RECURSO_NAO_ENCONTRADO,
    CodigoErro.ITEM_NAO_EDITAVEL,
  )
  async etiqueta(
    @TenantId() tenantId: string,
    @Param('filialId', ParseUuidOu404Pipe) filialId: string,
    @Param('codigo') codigo: string,
    @Query() query: EtiquetaQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const { filial, link, url } = await this.links.obterParaImprimir(tenantId, filialId, codigo);
    const pdf = await this.etiquetas.gerar(filial, link, url, query.preco === '1');
    res
      .status(HttpStatus.OK)
      .setHeader('Content-Type', 'application/pdf')
      .setHeader('Content-Disposition', `attachment; filename="etiqueta-${codigo}.pdf"`)
      // nome e preço podem mudar
      .setHeader('Cache-Control', 'private, no-store');
    res.send(pdf);
  }
}
