import { HttpStatus } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { QrCodeQueryDto } from '../dtos/qrcode-query.dto';
import type { QrCodeService } from '../services/qrcode.service';

const CACHE_QR_CODE = 'private, max-age=86400';

/** Resposta do QR Code da filial e dos links: calcula o ETag e só gera a imagem se o cliente não a tiver. */
export async function responderQrCode(
  qrCode: QrCodeService,
  url: string,
  codigo: string,
  query: QrCodeQueryDto,
  req: Request,
  res: Response,
): Promise<void> {
  const etag = qrCode.etag(url, query.formato, query.tamanho);
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', CACHE_QR_CODE);
  if (req.headers['if-none-match'] === etag) {
    res.status(HttpStatus.NOT_MODIFIED).end();
    return;
  }

  const { conteudo, contentType } = await qrCode.gerar(url, query.formato, query.tamanho);
  const disposicao =
    query.download === '1' ? `attachment; filename="qrcode-${codigo}.${query.formato}"` : 'inline';
  res
    .status(HttpStatus.OK)
    .setHeader('Content-Type', contentType)
    .setHeader('Content-Disposition', disposicao);
  res.send(conteudo);
}
