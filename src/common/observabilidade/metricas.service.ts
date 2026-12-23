import { Injectable } from '@nestjs/common';
import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from 'prom-client';

export type ResultadoCachePublico = 'hit' | 'miss' | 'negativo' | 'invalidado';

export type MotivoFalhaRegistroAcesso = 'timeout' | 'erro';

export type MotivoFalhaRegistroClique = MotivoFalhaRegistroAcesso;

/** Registro próprio (não o global do prom-client): cada app de teste tem o seu. */
@Injectable()
export class MetricasService {
  readonly registro = new Registry();

  readonly duracaoHttp = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'Duração das requisições HTTP',
    labelNames: ['metodo', 'rota', 'status'],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.2, 0.5, 1, 2],
    registers: [this.registro],
  });

  readonly cachePublico = new Counter({
    name: 'publico_cache_total',
    help: 'Leituras do cache da página pública por resultado',
    labelNames: ['resultado'],
    registers: [this.registro],
  });

  readonly entradasCachePublico = new Gauge({
    name: 'publico_cache_entradas',
    help: 'Entradas no cache da página pública',
    registers: [this.registro],
  });

  /** RN50: acessos à página pública gravados em acessos_filial. */
  readonly acessosRegistrados = new Counter({
    name: 'acessos_registrados_total',
    help: 'Acessos à página pública gravados',
    registers: [this.registro],
  });

  /** A página responde mesmo assim; a contagem daquele acesso se perde. */
  readonly acessosFalhas = new Counter({
    name: 'acessos_registro_falhas_total',
    help: 'Acessos à página pública não gravados, por motivo',
    labelNames: ['motivo'],
    registers: [this.registro],
  });

  /** RN64: cliques no botão de WhatsApp gravados em acessos_filial.cliques_whatsapp. */
  readonly cliquesWhatsappRegistrados = new Counter({
    name: 'cliques_whatsapp_registrados_total',
    help: 'Cliques no botão de WhatsApp da página pública gravados',
    registers: [this.registro],
  });

  /** O POST responde 204 mesmo assim (D10); a contagem daquele clique se perde. */
  readonly cliquesWhatsappFalhas = new Counter({
    name: 'cliques_whatsapp_registro_falhas_total',
    help: 'Cliques no botão de WhatsApp não gravados, por motivo',
    labelNames: ['motivo'],
    registers: [this.registro],
  });

  /** RN70: cliques nos botões das lojas de aplicativos gravados em acessos_filial. */
  readonly cliquesLojaAppRegistrados = new Counter({
    name: 'cliques_loja_app_registrados_total',
    help: 'Cliques nos botões das lojas de aplicativos da página pública gravados, por loja',
    labelNames: ['loja'],
    registers: [this.registro],
  });

  /** O POST responde 204 mesmo assim; a contagem daquele clique se perde. */
  readonly cliquesLojaAppFalhas = new Counter({
    name: 'cliques_loja_app_registro_falhas_total',
    help: 'Cliques nos botões das lojas de aplicativos não gravados, por loja e motivo',
    labelNames: ['loja', 'motivo'],
    registers: [this.registro],
  });

  /** RN77: aberturas de link de produto ou de categoria somadas em links_itens. */
  readonly acessosLinkRegistrados = new Counter({
    name: 'acessos_link_registrados_total',
    help: 'Aberturas de link de produto ou categoria gravadas, por tipo',
    labelNames: ['tipo'],
    registers: [this.registro],
  });

  /** A página responde mesmo assim; a contagem daquela abertura se perde. */
  readonly acessosLinkFalhas = new Counter({
    name: 'acessos_link_registro_falhas_total',
    help: 'Aberturas de link não gravadas, por tipo e motivo',
    labelNames: ['tipo', 'motivo'],
    registers: [this.registro],
  });

  readonly poolEmUso = new Gauge({
    name: 'db_pool_em_uso',
    help: 'Conexões do pool em uso',
    registers: [this.registro],
  });

  readonly poolEspera = new Gauge({
    name: 'db_pool_espera',
    help: 'Requisições esperando conexão do pool',
    registers: [this.registro],
  });

  constructor() {
    collectDefaultMetrics({ register: this.registro });
  }

  contarCache(resultado: ResultadoCachePublico): void {
    this.cachePublico.inc({ resultado });
  }

  contarAcessoRegistrado(): void {
    this.acessosRegistrados.inc();
  }

  contarFalhaRegistroAcesso(motivo: MotivoFalhaRegistroAcesso): void {
    this.acessosFalhas.inc({ motivo });
  }

  contarCliqueWhatsappRegistrado(): void {
    this.cliquesWhatsappRegistrados.inc();
  }

  contarFalhaRegistroCliqueWhatsapp(motivo: MotivoFalhaRegistroClique): void {
    this.cliquesWhatsappFalhas.inc({ motivo });
  }

  contarCliqueLojaAppRegistrado(loja: string): void {
    this.cliquesLojaAppRegistrados.inc({ loja });
  }

  contarFalhaRegistroCliqueLojaApp(loja: string, motivo: MotivoFalhaRegistroClique): void {
    this.cliquesLojaAppFalhas.inc({ loja, motivo });
  }

  contarAcessoLinkRegistrado(tipo: string): void {
    this.acessosLinkRegistrados.inc({ tipo });
  }

  contarFalhaRegistroAcessoLink(tipo: string, motivo: MotivoFalhaRegistroAcesso): void {
    this.acessosLinkFalhas.inc({ tipo, motivo });
  }

  async texto(): Promise<string> {
    return this.registro.metrics();
  }
}
