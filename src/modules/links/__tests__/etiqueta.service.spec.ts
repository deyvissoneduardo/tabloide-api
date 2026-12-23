import { Logger } from '@nestjs/common';
import { PDFDocument, PDFPage } from 'pdf-lib';
import sharp from 'sharp';
import { CodigoErro } from '../../../common/errors/codigos-erro';
import type { AppConfig } from '../../../config/app.config';
import type { Categoria } from '../../categorias/models/categoria.model';
import type { Filial } from '../../filiais/models/filial.model';
import { QrCodeService } from '../../filiais/services/qrcode.service';
import type { Lojista } from '../../lojistas/models/lojista.model';
import type { MidiaService } from '../../midia/services/midia.service';
import type { Produto } from '../../produtos/models/produto.model';
import type { VigenciaService } from '../../vigencia/services/vigencia.service';
import { ALTURA_A6, EtiquetaService, LIMITE_LOGO_MS, LARGURA_A6 } from '../services/etiqueta.service';

const URL = 'https://tabloide.app/f/k7Qm2xPa/w4Tn9cHb';
const FILIAL = { id: 'f1', tenantId: 't1' } as Filial;
const DO_PRODUTO = { codigo: 'w4Tn9cHb', tipo: 'PRODUTO' as const, itemId: 'p1' };
const DA_CATEGORIA = { codigo: 'p8Rk3mXa', tipo: 'CATEGORIA' as const, itemId: 'c1' };
const produto = (dados: object = {}) => ({
  nome: 'Café Torrado 500g',
  precoPromocionalCentavos: 1590,
  precoOriginalCentavos: 1990,
  dataInicio: '2026-12-01',
  dataLimite: '2026-12-31',
  deletedAt: null,
  ...dados,
});

describe('Funcionalidade: etiqueta A6 em PDF (RN78)', () => {
  const produtos = { findOne: jest.fn() };
  const categorias = { findOne: jest.fn() };
  const lojistas = { findOne: jest.fn() };
  const midia = { lerComoPng: jest.fn() };
  const qrCode = new QrCodeService({} as AppConfig);
  const service = new EtiquetaService(
    produtos as unknown as typeof Produto,
    categorias as unknown as typeof Categoria,
    lojistas as unknown as typeof Lojista,
    { hojeDaFilial: () => '2026-12-22' } as unknown as VigenciaService,
    midia as unknown as MidiaService,
    qrCode,
  );
  let png: Buffer;
  let textos: jest.SpyInstance;
  let imagens: jest.SpyInstance;

  beforeAll(async () => {
    png = await sharp({ create: { width: 40, height: 20, channels: 4, background: '#C8102E' } })
      .png()
      .toBuffer();
  });
  beforeEach(() => {
    jest.resetAllMocks();
    // a imagem de 709 px é CPU pura; o conteúdo dela é coberto no spec do QrCodeService
    jest.spyOn(qrCode, 'gerar').mockResolvedValue({ conteudo: png, contentType: 'image/png' });
    textos = jest.spyOn(PDFPage.prototype, 'drawText');
    imagens = jest.spyOn(PDFPage.prototype, 'drawImage');
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    produtos.findOne.mockResolvedValue(produto());
    categorias.findOne.mockResolvedValue({ nome: 'Mercearia', deletedAt: null });
    lojistas.findOne.mockResolvedValue({ nomeFantasia: 'Mercado Bom Preço', logoPath: null });
  });
  afterEach(() => jest.restoreAllMocks());

  const escritos = () => textos.mock.calls.map((c) => c[0] as string);
  const abrir = async (pdf: Buffer) => {
    const paginas = (await PDFDocument.load(pdf)).getPages();
    expect(paginas).toHaveLength(1);
    expect(paginas[0]!.getWidth()).toBeCloseTo(LARGURA_A6, 1);
    expect(paginas[0]!.getHeight()).toBeCloseTo(ALTURA_A6, 1);
  };

  it('Dado sem preço e sem logo, então 1 página A6 com o nome da loja e o QR Code da URL', async () => {
    await abrir(await service.gerar(FILIAL, DO_PRODUTO, URL, false));
    expect(qrCode.gerar).toHaveBeenCalledWith(URL, 'png', 709);
    expect(escritos()).toEqual([
      'Mercado Bom Preço',
      'Café Torrado 500g',
      'Aponte a câmera e',
      'veja a oferta',
    ]);
    expect(imagens).toHaveBeenCalledTimes(1);
    expect(produtos.findOne.mock.calls[0][0].where).toEqual({ id: 'p1', tenantId: 't1' });
  });

  it('Dado com preço, então de, por e validade', async () => {
    await abrir(await service.gerar(FILIAL, DO_PRODUTO, URL, true));
    expect(escritos().slice(-3)).toEqual(['de R$ 19,90  ', 'R$ 15,90', 'válido até 31/12']);
  });

  it('Dado agendado sem preço original nem limite, então "a partir de"', async () => {
    produtos.findOne.mockResolvedValue(
      produto({ dataInicio: '2026-12-25', dataLimite: null, precoOriginalCentavos: null }),
    );
    await service.gerar(FILIAL, DO_PRODUTO, URL, true);
    expect(escritos().slice(-2)).toEqual(['R$ 15,90', 'a partir de 25/12']);
  });

  it('Dado nome de 120 caracteres com emoji, então até 3 linhas e nenhum erro', async () => {
    produtos.findOne.mockResolvedValue(produto({ nome: `🔥 ${'Promoção '.repeat(13)}`.slice(0, 120) }));
    await abrir(await service.gerar(FILIAL, DO_PRODUTO, URL, false));
    const nome = escritos().slice(1, -2);
    expect(nome).toHaveLength(3);
    expect(nome[2]).toMatch(/…$/);
    expect(nome.join('')).not.toContain('🔥');
  });

  it('Dado o logo, então ele entra no lugar do nome; ilegível, volta o nome', async () => {
    lojistas.findOne.mockResolvedValue({ nomeFantasia: 'Mercado', logoPath: 't1/logo/a.webp' });
    midia.lerComoPng.mockResolvedValue(png);
    await abrir(await service.gerar(FILIAL, DO_PRODUTO, URL, false));
    expect(imagens).toHaveBeenCalledTimes(2);
    expect(escritos()).not.toContain('Mercado');

    midia.lerComoPng.mockRejectedValue(new Error('404'));
    await abrir(await service.gerar(FILIAL, DO_PRODUTO, URL, false));
    expect(escritos()).toContain('Mercado');
  });

  it('Dado o Storage que não responde, então no limite a etiqueta sai com o nome', async () => {
    lojistas.findOne.mockResolvedValue({ nomeFantasia: 'Mercado', logoPath: 't1/logo/a.webp' });
    midia.lerComoPng.mockReturnValue(new Promise(() => undefined));
    const limites: unknown[] = [];
    const esperar = jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void, ms: number) => {
      limites.push(ms);
      queueMicrotask(fn);
      return 0;
    }) as never);
    await service.gerar(FILIAL, DO_PRODUTO, URL, false).finally(() => esperar.mockRestore());
    expect(limites).toContain(LIMITE_LOGO_MS);
    expect(escritos()).toContain('Mercado');
  });

  it('E etiquetas simultâneas são desenhadas uma por vez', async () => {
    let emCurso = 0;
    let maximo = 0;
    jest.spyOn(qrCode, 'gerar').mockImplementation(async () => {
      maximo = Math.max(maximo, (emCurso += 1));
      await new Promise((r) => setImmediate(r));
      emCurso -= 1;
      return { conteudo: png, contentType: 'image/png' };
    });
    await Promise.all([1, 2, 3].map(() => service.gerar(FILIAL, DO_PRODUTO, URL, false)));
    expect(maximo).toBe(1);
  });

  it('Dado a categoria, então "veja as ofertas"; com preço, VALIDACAO_INVALIDA', async () => {
    await abrir(await service.gerar(FILIAL, DA_CATEGORIA, URL, false));
    expect(escritos().slice(1)).toEqual(['Mercearia', 'Aponte a câmera e', 'veja as ofertas']);
    await expect(service.gerar(FILIAL, DA_CATEGORIA, URL, true)).rejects.toMatchObject({
      codigo: CodigoErro.VALIDACAO_INVALIDA,
    });
  });

  it('Dado item vencido ou excluído, então ITEM_NAO_EDITAVEL', async () => {
    const erro = { codigo: CodigoErro.ITEM_NAO_EDITAVEL };
    for (const dados of [{ dataLimite: '2026-12-21' }, { deletedAt: new Date() }]) {
      produtos.findOne.mockResolvedValue(produto(dados));
      await expect(service.gerar(FILIAL, DO_PRODUTO, URL, false)).rejects.toMatchObject(erro);
    }
    categorias.findOne.mockResolvedValue({ nome: 'X', deletedAt: new Date() });
    await expect(service.gerar(FILIAL, DA_CATEGORIA, URL, false)).rejects.toMatchObject(erro);
  });

  it('Dado item ou lojista não encontrado, então 404', async () => {
    const erro = { codigo: CodigoErro.RECURSO_NAO_ENCONTRADO };
    lojistas.findOne.mockResolvedValue(null);
    await expect(service.gerar(FILIAL, DO_PRODUTO, URL, false)).rejects.toMatchObject(erro);
    produtos.findOne.mockResolvedValue(null);
    await expect(service.gerar(FILIAL, DO_PRODUTO, URL, false)).rejects.toMatchObject(erro);
    categorias.findOne.mockResolvedValue(null);
    await expect(service.gerar(FILIAL, DA_CATEGORIA, URL, false)).rejects.toMatchObject(erro);
  });
});
