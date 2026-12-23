import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import pLimit from 'p-limit';
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import { AppError } from '../../../common/errors/app.error';
import { CodigoErro } from '../../../common/errors/codigos-erro';
import { naoEncontrado } from '../../../common/errors/errors';
import { mensagemDeErro } from '../../../common/errors/mensagem-de-erro';
import { gravarComLimite } from '../../../common/utils/gravar-com-limite';
import type { DataISO } from '../../../common/utils/date-only';
import { Categoria } from '../../categorias/models/categoria.model';
import type { Filial } from '../../filiais/models/filial.model';
import { QrCodeService } from '../../filiais/services/qrcode.service';
import { Lojista } from '../../lojistas/models/lojista.model';
import { MidiaService } from '../../midia/services/midia.service';
import { Produto } from '../../produtos/models/produto.model';
import { calcularSituacao } from '../../vigencia/domain/situacao';
import { VigenciaService } from '../../vigencia/services/vigencia.service';
import {
  montarTextos,
  quebrarEmLinhas,
  textoImprimivel,
  type PrecoDaEtiqueta,
  type TextosDaEtiqueta,
} from '../domain/etiqueta';
import type { LinkAtivo } from './links.service';

const MM = 72 / 25.4;
export const LARGURA_A6 = 105 * MM;
export const ALTURA_A6 = 148 * MM;
const LARGURA_UTIL = 91 * MM;
const LADO_QR = 60 * MM;
/** ~300 dpi em 60 mm. */
const LADO_QR_PX = 709;
const LOGO = { largura: 60 * MM, altura: 18 * MM, ladoPx: 512 };
/** Storage lento não segura a etiqueta: ela sai com o nome da loja. */
export const LIMITE_LOGO_MS = 3_000;
const PRETO = rgb(0, 0, 0);

interface ItemDaEtiqueta {
  nome: string;
  preco: PrecoDaEtiqueta | null;
}

/** Etiqueta A6 em PDF do link de um produto ou de uma categoria (RN78). Nada é guardado. */
@Injectable()
export class EtiquetaService {
  private readonly logger = new Logger(EtiquetaService.name);
  /** Desenhar é CPU pura: uma por vez, para várias etiquetas não travarem a instância. */
  private readonly limite = pLimit(1);

  constructor(
    @InjectModel(Produto) private readonly produtoModel: typeof Produto,
    @InjectModel(Categoria) private readonly categoriaModel: typeof Categoria,
    @InjectModel(Lojista) private readonly lojistaModel: typeof Lojista,
    private readonly vigencia: VigenciaService,
    private readonly midia: MidiaService,
    private readonly qrCode: QrCodeService,
  ) {}

  async gerar(filial: Filial, link: LinkAtivo, url: string, comPreco: boolean): Promise<Buffer> {
    if (link.tipo === 'CATEGORIA' && comPreco)
      throw new AppError(
        CodigoErro.VALIDACAO_INVALIDA,
        'O preço só pode ser impresso na etiqueta de produto.',
      );
    const item =
      link.tipo === 'PRODUTO'
        ? await this.produto(filial, link.itemId, comPreco)
        : await this.categoria(filial, link.itemId);
    const lojista = await this.lojistaModel.findOne({
      where: { id: filial.tenantId },
      attributes: ['id', 'nomeFantasia', 'logoPath'],
    });
    if (!lojista) throw naoEncontrado();
    const logo = await this.lerLogo(lojista.logoPath);
    const textos = montarTextos(link.tipo, item.nome, item.preco);
    return this.limite(async () => {
      const qr = await this.qrCode.gerar(url, 'png', LADO_QR_PX);
      return this.desenhar(textos, lojista.nomeFantasia, logo, qr.conteudo as Buffer);
    });
  }

  /** Vencido ou excluído: 409, para não imprimir oferta morta. */
  private async produto(filial: Filial, id: string, comPreco: boolean): Promise<ItemDaEtiqueta> {
    const produto = await this.produtoModel.findOne({
      where: { id, tenantId: filial.tenantId },
      paranoid: false,
    });
    if (!produto) throw naoEncontrado();
    const hoje: DataISO = this.vigencia.hojeDaFilial(filial);
    const situacao = calcularSituacao(
      {
        dataInicio: produto.dataInicio,
        dataLimite: produto.dataLimite,
        deletedAt: produto.deletedAt ?? null,
      },
      hoje,
    );
    if (situacao === 'VENCIDO' || situacao === 'EXCLUIDO') throw new AppError(CodigoErro.ITEM_NAO_EDITAVEL);
    return {
      nome: produto.nome,
      preco: comPreco
        ? {
            precoPromocionalCentavos: produto.precoPromocionalCentavos,
            precoOriginalCentavos: produto.precoOriginalCentavos ?? null,
            dataInicio: produto.dataInicio,
            dataLimite: produto.dataLimite ?? null,
            agendado: situacao === 'AGENDADO',
          }
        : null,
    };
  }

  /** Sem produto vigente ainda imprime: o QR Code da categoria é permanente. Excluída: 409. */
  private async categoria(filial: Filial, id: string): Promise<ItemDaEtiqueta> {
    const categoria = await this.categoriaModel.findOne({
      where: { id, tenantId: filial.tenantId },
      paranoid: false,
    });
    if (!categoria) throw naoEncontrado();
    if (categoria.deletedAt) throw new AppError(CodigoErro.ITEM_NAO_EDITAVEL);
    return { nome: categoria.nome, preco: null };
  }

  /** Logo ilegível não impede a etiqueta: sai com o nome fantasia. */
  private async lerLogo(caminho: string | null): Promise<Buffer | null> {
    if (caminho === null) return null;
    try {
      const leitura = this.midia.lerComoPng(caminho, LOGO.ladoPx);
      if ((await gravarComLimite(leitura, LIMITE_LOGO_MS)) !== 'timeout') return await leitura;
      this.logger.warn({ evento: 'etiqueta.logo_timeout', caminho });
      return null;
    } catch (err) {
      this.logger.warn({ evento: 'etiqueta.logo_ilegivel', caminho, erro: mensagemDeErro(err) });
      return null;
    }
  }

  private async desenhar(
    textos: TextosDaEtiqueta,
    nomeFantasia: string,
    logo: Buffer | null,
    qr: Buffer,
  ): Promise<Buffer> {
    const pdf = await PDFDocument.create({ updateMetadata: false });
    const normal = await pdf.embedFont(StandardFonts.Helvetica);
    const negrito = await pdf.embedFont(StandardFonts.HelveticaBold);
    const suportados = new Set(normal.getCharacterSet());
    const pagina = pdf.addPage([LARGURA_A6, ALTURA_A6]);

    if (logo) this.imagem(pagina, await pdf.embedPng(logo), 6 * MM);
    else
      this.linhas(
        pagina,
        negrito,
        16,
        14 * MM,
        7 * MM,
        textoImprimivel(nomeFantasia, suportados, 'Ofertas'),
        2,
      );
    this.linhas(pagina, negrito, 14, 30 * MM, 6 * MM, textoImprimivel(textos.nome, suportados, 'Oferta'), 3);

    pagina.drawImage(await pdf.embedPng(qr), {
      x: (LARGURA_A6 - LADO_QR) / 2,
      y: ALTURA_A6 - 46 * MM - LADO_QR,
      width: LADO_QR,
      height: LADO_QR,
    });
    textos.chamada.forEach((t, i) => this.centralizar(pagina, normal, 12, (111 + i * 5.5) * MM, t));

    if (textos.preco) this.preco(pagina, normal, negrito, textos.preco);
    if (textos.validade) this.centralizar(pagina, normal, 10, 138 * MM, textos.validade);
    return Buffer.from(await pdf.save());
  }

  private preco(
    pagina: PDFPage,
    normal: PDFFont,
    negrito: PDFFont,
    { original, promocional }: NonNullable<TextosDaEtiqueta['preco']>,
  ): void {
    const de = original === null ? '' : `${original}  `;
    const larguraDe = normal.widthOfTextAtSize(de, 11);
    const x = (LARGURA_A6 - larguraDe - negrito.widthOfTextAtSize(promocional, 20)) / 2;
    const y = ALTURA_A6 - 129 * MM;
    if (de) pagina.drawText(de, { x, y, size: 11, font: normal, color: PRETO });
    pagina.drawText(promocional, { x: x + larguraDe, y, size: 20, font: negrito, color: PRETO });
  }

  private imagem(pagina: PDFPage, imagem: PDFImage, topo: number): void {
    const { width, height } = imagem.scaleToFit(LOGO.largura, LOGO.altura);
    const y = ALTURA_A6 - topo - (LOGO.altura + height) / 2;
    pagina.drawImage(imagem, { x: (LARGURA_A6 - width) / 2, y, width, height });
  }

  private linhas(
    pagina: PDFPage,
    fonte: PDFFont,
    tamanho: number,
    topo: number,
    entrelinha: number,
    texto: string,
    maximo: number,
  ): void {
    quebrarEmLinhas(texto, LARGURA_UTIL, maximo, (t) => fonte.widthOfTextAtSize(t, tamanho)).forEach((l, i) =>
      this.centralizar(pagina, fonte, tamanho, topo + i * entrelinha, l),
    );
  }

  /** `base` é a distância da linha de base ao topo da página. */
  private centralizar(pagina: PDFPage, fonte: PDFFont, tamanho: number, base: number, texto: string): void {
    pagina.drawText(texto, {
      x: (LARGURA_A6 - fonte.widthOfTextAtSize(texto, tamanho)) / 2,
      y: ALTURA_A6 - base,
      size: tamanho,
      font: fonte,
      color: PRETO,
    });
  }
}
