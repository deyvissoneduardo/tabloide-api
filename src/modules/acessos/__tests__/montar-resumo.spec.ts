import type { DataISO } from '../../../common/utils/date-only';
import { montarResumo, taxaDeClique, type EntradaResumo } from '../domain/montar-resumo';

const d = (s: string) => s as DataISO;

const SEM_CLIQUES = { android: 0, ios: 0 };

const entrada = (parcial: Partial<EntradaResumo> = {}): EntradaResumo => ({
  intervalo: { inicio: d('2026-11-01'), fim: d('2026-11-05') },
  filiais: [],
  totaisPorFilial: new Map(),
  porData: [],
  porHora: [],
  porDiaSemana: [],
  iniciosPanfleto: [],
  lojasLiberadas: { android: false, ios: false },
  ...parcial,
});

const t = (acessos: number, cliques = 0) => ({ acessos, cliques });

describe('Funcionalidade: montar o resumo de acessos (RN54, RN57, RN65, RN66)', () => {
  describe('Cenário: dias sem acesso no meio do período', () => {
    it('Então porDia é contínuo, com 0 nos buracos, e total é a soma', () => {
      const r = montarResumo(
        entrada({
          porData: [
            { data: d('2026-11-01'), total: 3, cliques: 1, cliquesLojasApp: SEM_CLIQUES },
            { data: d('2026-11-04'), total: 5, cliques: 0, cliquesLojasApp: SEM_CLIQUES },
          ],
        }),
      );
      expect(r.porDia).toEqual([
        { data: '2026-11-01', total: 3, cliquesWhatsapp: 1 },
        { data: '2026-11-02', total: 0, cliquesWhatsapp: 0 },
        { data: '2026-11-03', total: 0, cliquesWhatsapp: 0 },
        { data: '2026-11-04', total: 5, cliquesWhatsapp: 0 },
        { data: '2026-11-05', total: 0, cliquesWhatsapp: 0 },
      ]);
      expect(r.total).toBe(8);
      expect(r.cliquesWhatsapp).toBe(1);
    });
  });

  describe('Cenário: ranking de filiais', () => {
    it('Então ordena por total desc, empate por nome, e esconde a excluída sem acesso', () => {
      const r = montarResumo(
        entrada({
          filiais: [
            { id: 'a', nome: 'Centro', excluida: false },
            { id: 'b', nome: 'Bairro Novo', excluida: false },
            { id: 'c', nome: 'Água Branca', excluida: false },
            { id: 'x', nome: 'Antiga sem acesso', excluida: true },
            { id: 'y', nome: 'Antiga com acesso', excluida: true },
          ],
          totaisPorFilial: new Map([
            ['a', t(10, 1)],
            ['b', t(10)],
            ['y', t(2)],
          ]),
        }),
      );
      expect(r.porFilial).toEqual([
        { filialId: 'b', nome: 'Bairro Novo', excluida: false, total: 10, cliquesWhatsapp: 0 },
        { filialId: 'a', nome: 'Centro', excluida: false, total: 10, cliquesWhatsapp: 1 },
        { filialId: 'y', nome: 'Antiga com acesso', excluida: true, total: 2, cliquesWhatsapp: 0 },
        { filialId: 'c', nome: 'Água Branca', excluida: false, total: 0, cliquesWhatsapp: 0 },
      ]);
    });

    it('E a filial excluída só com cliques no período aparece (RN66), ordenada por acessos', () => {
      const r = montarResumo(
        entrada({
          filiais: [
            { id: 'a', nome: 'Centro', excluida: false },
            { id: 'z', nome: 'Antiga só com cliques', excluida: true },
          ],
          totaisPorFilial: new Map([
            ['a', t(1)],
            ['z', t(0, 3)],
          ]),
        }),
      );
      expect(r.porFilial).toEqual([
        { filialId: 'a', nome: 'Centro', excluida: false, total: 1, cliquesWhatsapp: 0 },
        { filialId: 'z', nome: 'Antiga só com cliques', excluida: true, total: 0, cliquesWhatsapp: 3 },
      ]);
    });
  });

  describe('Cenário: cliques no WhatsApp e taxa de clique (RN65)', () => {
    it('Dado 100 acessos e 5 cliques, então cliquesWhatsapp = 5 e taxa = 5', () => {
      const r = montarResumo(
        entrada({
          porData: [
            { data: d('2026-11-01'), total: 60, cliques: 2, cliquesLojasApp: SEM_CLIQUES },
            { data: d('2026-11-03'), total: 40, cliques: 3, cliquesLojasApp: SEM_CLIQUES },
          ],
        }),
      );
      expect(r.cliquesWhatsapp).toBe(5);
      expect(r.taxaCliqueWhatsapp).toBe(5);
    });

    it('Dado 0 acessos e 0 cliques, então taxa null', () => {
      const r = montarResumo(entrada());
      expect(r.cliquesWhatsapp).toBe(0);
      expect(r.taxaCliqueWhatsapp).toBeNull();
    });

    it('Dado só cliques (0 acessos), então taxa null e cliques contados', () => {
      const r = montarResumo(
        entrada({ porData: [{ data: d('2026-11-02'), total: 0, cliques: 2, cliquesLojasApp: SEM_CLIQUES }] }),
      );
      expect(r.cliquesWhatsapp).toBe(2);
      expect(r.taxaCliqueWhatsapp).toBeNull();
    });

    it.each([
      [42, 1000, 4.2],
      [1, 3, 33.3],
      [2, 3, 66.7],
      [7, 2, 350],
    ])('Dado %i cliques e %i acessos, então taxa %d (1 casa, sem limite em 100)', (cliques, acessos, taxa) =>
      expect(taxaDeClique(cliques, acessos)).toBe(taxa),
    );

    it('E o pico continua só de acessos: cliques não mudam a disponibilidade', () => {
      const r = montarResumo(
        entrada({
          porData: [{ data: d('2026-11-01'), total: 99, cliques: 50, cliquesLojasApp: SEM_CLIQUES }],
        }),
      );
      expect(r.pico.disponivel).toBe(false);
    });
  });

  describe('Esquema do Cenário: horário de pico só com volume mínimo', () => {
    it('Dado 99 acessos, então indisponível e vetores null', () => {
      const r = montarResumo(
        entrada({
          porData: [{ data: d('2026-11-01'), total: 99, cliques: 0, cliquesLojasApp: SEM_CLIQUES }],
        }),
      );
      expect(r.pico).toEqual({ disponivel: false, minimo: 100, porHora: null, porDiaSemana: null });
    });

    it('Dado 100 acessos, então 24 horas e 7 dias, com ISODOW 1 (segunda) no índice 0', () => {
      const r = montarResumo(
        entrada({
          porData: [{ data: d('2026-11-01'), total: 100, cliques: 0, cliquesLojasApp: SEM_CLIQUES }],
          porHora: [
            { hora: 0, total: 1 },
            { hora: 23, total: 99 },
          ],
          porDiaSemana: [
            { diaSemana: 1, total: 40 },
            { diaSemana: 7, total: 60 },
          ],
        }),
      );
      expect(r.pico.disponivel).toBe(true);
      expect(r.pico.porHora).toHaveLength(24);
      expect(r.pico.porHora![0]).toBe(1);
      expect(r.pico.porHora![23]).toBe(99);
      expect(r.pico.porDiaSemana).toEqual([40, 0, 0, 0, 0, 0, 60]);
    });
  });

  describe('Cenário: inícios de panfleto e intervalo', () => {
    it('Então repassa como vieram', () => {
      const inicios = [{ data: d('2026-11-02'), filialId: 'a' }];
      const r = montarResumo(entrada({ iniciosPanfleto: inicios }));
      expect(r.iniciosPanfleto).toEqual(inicios);
      expect(r.intervalo).toEqual({ inicio: '2026-11-01', fim: '2026-11-05' });
    });
  });

  describe('Cenário: cliques nas lojas de aplicativos (RN71)', () => {
    const porData = [
      { data: d('2026-11-01'), total: 1, cliques: 0, cliquesLojasApp: { android: 2, ios: 1 } },
      { data: d('2026-11-04'), total: 0, cliques: 0, cliquesLojasApp: { android: 3, ios: 0 } },
    ];

    it.each([
      [
        { android: true, ios: true },
        { android: 5, ios: 1 },
      ],
      [{ android: true, ios: false }, { android: 5 }],
      [{ android: false, ios: false }, {}],
    ])('Dado liberadas %j, então %j', (lojasLiberadas, esperado) =>
      expect(montarResumo(entrada({ porData, lojasLiberadas })).cliquesLojasApp).toEqual(esperado),
    );

    it('E loja liberada sem cliques vem com 0', () =>
      expect(
        montarResumo(entrada({ lojasLiberadas: { android: false, ios: true } })).cliquesLojasApp,
      ).toEqual({ ios: 0 }));
  });
});
