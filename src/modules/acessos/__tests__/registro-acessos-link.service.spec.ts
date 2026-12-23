import type { Sequelize } from 'sequelize-typescript';
import { MetricasService } from '../../../common/observabilidade/metricas.service';
import { RegistroAcessosLinkService } from '../services/registro-acessos-link.service';
import { REGISTRO_ACESSO_TIMEOUT_MS } from '../services/registro-acessos.service';

const ACESSO = { tenantId: 't1', codigo: 'w4Tn9cHb', tipo: 'PRODUTO' as const };

describe('Funcionalidade: somar a abertura de um link (RN77)', () => {
  const sequelize = { query: jest.fn() };
  let metricas: MetricasService;
  let service: RegistroAcessosLinkService;

  beforeEach(() => {
    jest.resetAllMocks();
    metricas = new MetricasService();
    service = new RegistroAcessosLinkService(sequelize as unknown as Sequelize, metricas);
  });
  afterEach(() => jest.useRealTimers());

  it('Então soma 1 no link do tenant, sem mexer em updated_at, e conta a métrica', async () => {
    sequelize.query.mockResolvedValue([undefined, 1]);
    await service.registrar(ACESSO);
    const [sql, opcoes] = sequelize.query.mock.calls[0];
    expect(sql).toContain('SET acessos = acessos + 1');
    expect(sql).toContain('tenant_id = :tenantId');
    expect(sql).not.toContain('updated_at');
    expect(opcoes.replacements).toEqual({ tenantId: 't1', codigo: 'w4Tn9cHb' });
    expect(await metricas.texto()).toContain('acessos_link_registrados_total{tipo="PRODUTO"} 1');
  });

  it('Dado erro do banco, então não rejeita e conta a falha', async () => {
    sequelize.query.mockRejectedValue(new Error('conexão recusada'));
    await expect(service.registrar(ACESSO)).resolves.toBeUndefined();
    expect(await metricas.texto()).toContain(
      'acessos_link_registro_falhas_total{tipo="PRODUTO",motivo="erro"} 1',
    );
  });

  it('Dado o banco mais lento que o limite, então resolve no limite e conta "timeout"', async () => {
    jest.useFakeTimers();
    sequelize.query.mockReturnValue(new Promise(() => undefined));
    const pendente = service.registrar({ ...ACESSO, tipo: 'CATEGORIA' });
    await jest.advanceTimersByTimeAsync(REGISTRO_ACESSO_TIMEOUT_MS);
    await expect(pendente).resolves.toBeUndefined();
    expect(await metricas.texto()).toContain(
      'acessos_link_registro_falhas_total{tipo="CATEGORIA",motivo="timeout"} 1',
    );
  });
});
