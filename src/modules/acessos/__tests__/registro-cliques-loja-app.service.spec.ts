import type { Sequelize } from 'sequelize-typescript';
import type { ClockService } from '../../../common/clock/clock.service';
import { MetricasService } from '../../../common/observabilidade/metricas.service';
import { RegistroCliquesLojaAppService } from '../services/registro-cliques-loja-app.service';
import { REGISTRO_CLIQUE_TIMEOUT_MS } from '../services/registro-cliques-whatsapp.service';

const CLIQUE = { tenantId: 't1', filialId: 'f1', fuso: 'America/Manaus', loja: 'android' as const };

describe('Funcionalidade: gravar um clique numa loja de aplicativos (RN70)', () => {
  const sequelize = { query: jest.fn() };
  let metricas: MetricasService;
  let service: RegistroCliquesLojaAppService;

  beforeEach(() => {
    jest.resetAllMocks();
    metricas = new MetricasService();
    jest.spyOn(metricas, 'contarCliqueLojaAppRegistrado');
    jest.spyOn(metricas, 'contarFalhaRegistroCliqueLojaApp');
    jest.spyOn(metricas, 'contarAcessoRegistrado');
    service = new RegistroCliquesLojaAppService(
      sequelize as unknown as Sequelize,
      // 00:30 em Brasília = 23:30 do dia anterior em Manaus
      { agora: () => new Date('2026-10-19T03:30:00Z') } as ClockService,
      metricas,
    );
  });
  afterEach(() => jest.useRealTimers());

  describe('Cenário: gravação bem-sucedida', () => {
    it.each([
      ['android' as const, 'cliques_loja_android'],
      ['ios' as const, 'cliques_loja_ios'],
    ])('Dado %s, então soma só em %s, na hora local da filial, e conta a métrica', async (loja, coluna) => {
      sequelize.query.mockResolvedValue([undefined, 1]);
      await service.registrar({ ...CLIQUE, loja });
      const [sql, opcoes] = sequelize.query.mock.calls[0];
      expect(sql).toContain('VALUES (:tenantId, :filialId, :data, :hora, 0, 1)');
      expect(sql).toContain('ON CONFLICT (filial_id, data, hora)');
      expect(sql).toContain(`hora, quantidade, ${coluna})`);
      expect(sql).toContain(`DO UPDATE SET ${coluna} = acessos_filial.${coluna} + 1`);
      expect(sql).not.toContain('quantidade = acessos_filial.quantidade');
      expect(opcoes.replacements).toEqual({ tenantId: 't1', filialId: 'f1', data: '2026-10-18', hora: 23 });
      expect(opcoes.transaction).toBeUndefined();
      expect(metricas.contarCliqueLojaAppRegistrado).toHaveBeenCalledTimes(1);
      expect(metricas.contarFalhaRegistroCliqueLojaApp).not.toHaveBeenCalled();
      expect(metricas.contarAcessoRegistrado).not.toHaveBeenCalled();
    });

    it('E a métrica aparece no texto do Prometheus', async () => {
      sequelize.query.mockResolvedValue([undefined, 1]);
      await service.registrar(CLIQUE);
      expect(await metricas.texto()).toContain('cliques_loja_app_registrados_total{loja="android"} 1');
    });
  });

  describe('Cenário: erro do banco', () => {
    it('Então não rejeita e conta a falha com motivo "erro"', async () => {
      sequelize.query.mockRejectedValue(new Error('conexão recusada'));
      await expect(service.registrar(CLIQUE)).resolves.toBeUndefined();
      expect(metricas.contarFalhaRegistroCliqueLojaApp).toHaveBeenCalledWith('android', 'erro');
      expect(metricas.contarCliqueLojaAppRegistrado).not.toHaveBeenCalled();
      expect(await metricas.texto()).toContain(
        'cliques_loja_app_registro_falhas_total{loja="android",motivo="erro"} 1',
      );
    });
  });

  describe('Cenário: erro síncrono antes da query (fuso inválido)', () => {
    it('Então não rejeita e conta a falha com motivo "erro"', async () => {
      await expect(service.registrar({ ...CLIQUE, fuso: 'Nada/Existe' })).resolves.toBeUndefined();
      expect(sequelize.query).not.toHaveBeenCalled();
      expect(metricas.contarFalhaRegistroCliqueLojaApp).toHaveBeenCalledWith('android', 'erro');
    });
  });

  describe('Cenário: banco mais lento que o limite', () => {
    it('Então resolve no limite, conta "timeout" e ignora o erro tardio', async () => {
      jest.useFakeTimers();
      let rejeitar!: (e: Error) => void;
      sequelize.query.mockReturnValue(new Promise((_r, rej) => (rejeitar = rej)));
      const pendente = service.registrar(CLIQUE);
      await jest.advanceTimersByTimeAsync(REGISTRO_CLIQUE_TIMEOUT_MS - 1);
      expect(metricas.contarFalhaRegistroCliqueLojaApp).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      await expect(pendente).resolves.toBeUndefined();
      expect(metricas.contarFalhaRegistroCliqueLojaApp).toHaveBeenCalledWith('android', 'timeout');
      rejeitar(new Error('tarde demais'));
      await Promise.resolve();
      expect(metricas.contarFalhaRegistroCliqueLojaApp).toHaveBeenCalledTimes(1);
      expect(jest.getTimerCount()).toBe(0);
    });
  });
});
