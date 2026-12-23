import { criarAppDeController } from '../../../../test/helpers/app-de-controller';
import { FuncionalidadesController } from '../controllers/funcionalidades.controller';
import type { LojistaAtivacao } from '../models/lojista-ativacao.model';
import { FuncionalidadesService } from '../services/funcionalidades.service';

describe('Funcionalidade: funções liberadas para o lojista (RN72)', () => {
  const model = { findOne: jest.fn() };
  const service = new FuncionalidadesService(model as unknown as typeof LojistaAtivacao);
  beforeEach(() => jest.resetAllMocks());

  it('Então lê a ativação do tenant e normaliza o jsonb', async () => {
    model.findOne.mockResolvedValue({ funcionalidades: { linkProduto: true, linkCategoria: 'true' } });
    expect(await service.obter('t1')).toMatchObject({ linkProduto: true, linkCategoria: false });
    expect(model.findOne.mock.calls[0][0].where).toEqual({ lojistaId: 't1' });
  });

  it('E sem ativação nada está liberado', async () => {
    model.findOne.mockResolvedValue(null);
    expect(await service.obter('t1')).toMatchObject({ linkProduto: false, linkCategoria: false });
  });

  it('E a rota devolve só as duas chaves de link, do tenant do token', async () => {
    model.findOne.mockResolvedValue({ funcionalidades: { linkProduto: true, lojaIos: true } });
    const { app, http } = await criarAppDeController({
      controllers: [FuncionalidadesController],
      providers: [{ provide: FuncionalidadesService, useValue: service }],
    });
    const r = await http().get('/v1/painel/lojista/funcionalidades').expect(200);
    expect(r.body).toEqual({ linkProduto: true, linkCategoria: false });
    expect(model.findOne.mock.calls[0][0].where).toEqual({ lojistaId: 'T1' });
    await app.close();
  });
});
