import type { INestApplication } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';
import { criarAppDeController } from '../../../../test/helpers/app-de-controller';
import { QrCodeService } from '../../filiais/services/qrcode.service';
import { LinksController } from '../controllers/links.controller';
import { EtiquetaService } from '../services/etiqueta.service';
import { GerenciarLinksService } from '../services/gerenciar-links.service';
import { LinksService } from '../services/links.service';

const FILIAL = uuidv7();
const ROTA = `/v1/painel/filiais/${FILIAL}/links`;
const COD = 'w4Tn9cHb';

describe('Funcionalidade: rotas de QR Codes (RN78–RN81)', () => {
  const gerenciar = {
    listar: jest.fn(),
    alterarItem: jest.fn(),
    alterarFilial: jest.fn(),
    alterarTodos: jest.fn(),
  };
  const links = { obterParaImprimir: jest.fn() };
  const etiquetas = { gerar: jest.fn() };
  const qrCode = { etag: jest.fn(), gerar: jest.fn() };
  let app: INestApplication;
  let http: Awaited<ReturnType<typeof criarAppDeController>>['http'];

  beforeAll(async () => {
    ({ app, http } = await criarAppDeController({
      controllers: [LinksController],
      providers: [
        { provide: GerenciarLinksService, useValue: gerenciar },
        { provide: LinksService, useValue: links },
        { provide: EtiquetaService, useValue: etiquetas },
        { provide: QrCodeService, useValue: qrCode },
      ],
    }));
  });
  beforeEach(() => {
    jest.resetAllMocks();
    for (const metodo of Object.values(gerenciar)) metodo.mockResolvedValue({ ok: true });
    links.obterParaImprimir.mockResolvedValue({ filial: { id: FILIAL }, link: { codigo: COD }, url: 'URL' });
    etiquetas.gerar.mockResolvedValue(Buffer.from('%PDF'));
    qrCode.etag.mockReturnValue('W/"q"');
    qrCode.gerar.mockResolvedValue({ conteudo: Buffer.from('png'), contentType: 'image/png' });
  });
  afterAll(() => app.close());

  it('Então GET lista com paginação e busca do tenant do token', async () => {
    await http().get(ROTA).query({ pagina: 2, busca: ' cafe ' }).expect(200);
    expect(gerenciar.listar).toHaveBeenCalledWith('T1', FILIAL, { pagina: 2, porPagina: 50, busca: 'cafe' });
  });

  it('E cada PATCH chama a sua operação', async () => {
    await http().patch(ROTA).send({ ativo: false }).expect(200);
    await http().patch(`${ROTA}/filial`).send({ ativo: true }).expect(200);
    await http().patch(`${ROTA}/${COD}`).send({ ativo: false }).expect(200);
    expect(gerenciar.alterarTodos).toHaveBeenCalledWith('T1', FILIAL, false);
    expect(gerenciar.alterarFilial).toHaveBeenCalledWith('T1', FILIAL, true);
    expect(gerenciar.alterarItem).toHaveBeenCalledTimes(1);
    expect(gerenciar.alterarItem).toHaveBeenCalledWith('T1', FILIAL, COD, false);
  });

  it.each([
    [{}],
    [{ ativo: 'false' }],
    [{ ativo: null }],
    [{ ativo: true, codigo: 'aaaaaaaa' }],
    [{ ativo: true, url: 'x' }],
  ])('E o corpo %j é recusado nas três rotas: o endereço nunca é editado', async (corpo) => {
    for (const rota of [ROTA, `${ROTA}/filial`, `${ROTA}/${COD}`])
      await http().patch(rota).send(corpo).expect(400);
    expect(gerenciar.alterarItem).not.toHaveBeenCalled();
  });

  it('E o QR Code usa a URL do link, com ETag, 304 e download', async () => {
    const r = await http().get(`${ROTA}/${COD}/qrcode`).query({ formato: 'png', download: '1' }).expect(200);
    expect(qrCode.gerar).toHaveBeenCalledWith('URL', 'png', 512);
    expect(r.headers['content-disposition']).toBe(`attachment; filename="qrcode-${COD}.png"`);
    expect(r.headers['cache-control']).toBe('private, max-age=86400');
    await http().get(`${ROTA}/${COD}/qrcode`).set('If-None-Match', 'W/"q"').expect(304);
    expect(qrCode.gerar).toHaveBeenCalledTimes(1);
  });

  it('E a etiqueta é PDF sem cache, com preço só quando pedido', async () => {
    const r = await http().get(`${ROTA}/${COD}/etiqueta`).expect(200);
    expect(r.headers['content-type']).toBe('application/pdf');
    expect(r.headers['cache-control']).toBe('private, no-store');
    await http().get(`${ROTA}/${COD}/etiqueta`).query({ preco: '1' }).expect(200);
    expect(etiquetas.gerar.mock.calls.map((c) => c[3])).toEqual([false, true]);
    await http().get(`${ROTA}/${COD}/etiqueta`).query({ preco: 'sim' }).expect(400);
  });
});
