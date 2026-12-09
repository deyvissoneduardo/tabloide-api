import { gravarComLimite } from '../gravar-com-limite';

describe('Funcionalidade: esperar uma gravação com limite de tempo (D5, D10)', () => {
  afterEach(() => jest.useRealTimers());

  describe('Cenário: gravação antes do limite', () => {
    it('Então resolve "gravado" e limpa o timer', async () => {
      jest.useFakeTimers();
      await expect(gravarComLimite(Promise.resolve(1), 250)).resolves.toBe('gravado');
      expect(jest.getTimerCount()).toBe(0);
    });
  });

  describe('Cenário: gravação falha antes do limite', () => {
    it('Então rejeita com o erro da gravação e limpa o timer', async () => {
      jest.useFakeTimers();
      await expect(gravarComLimite(Promise.reject(new Error('banco caiu')), 250)).rejects.toThrow(
        'banco caiu',
      );
      expect(jest.getTimerCount()).toBe(0);
    });
  });

  describe('Cenário: gravação mais lenta que o limite', () => {
    it('Então resolve "timeout" no limite e o erro tardio não vira rejeição solta', async () => {
      jest.useFakeTimers();
      let rejeitar!: (e: Error) => void;
      const lenta = new Promise((_r, rej) => (rejeitar = rej));
      const pendente = gravarComLimite(lenta, 250);
      await jest.advanceTimersByTimeAsync(249);
      let resolvido = false;
      void pendente.then(() => (resolvido = true));
      await Promise.resolve();
      expect(resolvido).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      await expect(pendente).resolves.toBe('timeout');
      expect(jest.getTimerCount()).toBe(0);
      jest.useRealTimers();
      const naoTratadas: unknown[] = [];
      const ouvir = (e: unknown) => naoTratadas.push(e);
      process.on('unhandledRejection', ouvir);
      rejeitar(new Error('tarde demais'));
      await new Promise((r) => setImmediate(r));
      process.off('unhandledRejection', ouvir);
      expect(naoTratadas).toEqual([]);
    });
  });
});
