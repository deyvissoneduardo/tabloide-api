import { umEndereco } from '../../../../../test/factories/endereco-filial.factory';
import { MetricasService } from '../../../../common/observabilidade/metricas.service';
import type { DataISO } from '../../../../common/utils/date-only';
import type { AppConfig } from '../../../../config/app.config';
import { StatusLojista } from '../../../lojistas/models/status-lojista';
import type { FilialPublicaRow, ProdutoRow } from '../../domain/montar-pagina';
import { PaginaPublicaCache, type PaginaPublicaPronta } from '../pagina-publica.cache';

export const configCache = (opcoes: Partial<AppConfig['publicoCache']> = {}) =>
  ({
    publicoCache: { max: 5000, ttlMaxSeg: 60, negativoSeg: 10, desativado: false, ...opcoes },
  }) as AppConfig;

export const novoCache = (opcoes: Partial<AppConfig['publicoCache']> = {}) =>
  new PaginaPublicaCache(configCache(opcoes), new MetricasService());

/** Builder da linha da consulta 1. */
export function umaFilialPublica() {
  const filial: FilialPublicaRow = {
    id: 'f1',
    tenantId: 't1',
    nome: 'Centro',
    endereco: umEndereco(),
    fusoHorario: 'America/Sao_Paulo',
    sePanfleto: false,
    whatsapp: null,
    whatsappMensagem: null,
    qrcodeAtivo: true,
    lojista: {
      nomeFantasia: 'Mercado Bom Preço',
      logoPath: null,
      configuracaoPagina: {},
      status: StatusLojista.ATIVO,
      funcionalidades: {},
    },
  };
  const builder = {
    comStatus(status: StatusLojista) {
      filial.lojista.status = status;
      return builder;
    },
    comFuso(fuso: string) {
      filial.fusoHorario = fuso;
      return builder;
    },
    comWhatsapp(whatsapp: string | null, whatsappMensagem: string | null = null) {
      filial.whatsapp = whatsapp;
      filial.whatsappMensagem = whatsappMensagem;
      return builder;
    },
    comLojasApp(funcionalidades: unknown, lojasApp: object) {
      filial.lojista.funcionalidades = funcionalidades;
      filial.lojista.configuracaoPagina = { lojasApp };
      return builder;
    },
    comQrCode(ativo: boolean, funcionalidades: unknown) {
      filial.qrcodeAtivo = ativo;
      filial.lojista.funcionalidades = funcionalidades;
      return builder;
    },
    comSePanfleto(valor = true) {
      filial.sePanfleto = valor;
      return builder;
    },
    build: () => structuredClone(filial),
  };
  return builder;
}

export const umProduto = (nome: string, categoria: string, dados: Partial<ProdutoRow> = {}): ProdutoRow => ({
  id: `id-${nome}`,
  nome,
  quantidade: null,
  precoPromocionalCentavos: 100,
  precoOriginalCentavos: null,
  descricao: null,
  observacao: null,
  fotoPath: null,
  dataLimite: null,
  posicao: null,
  categoria: { id: `c-${categoria}`, nome: categoria, posicao: null },
  ...dados,
});

export const umaPaginaPronta = (dados: Partial<PaginaPublicaPronta> = {}): PaginaPublicaPronta => ({
  corpo: '{}',
  corpoGzip: Buffer.from(''),
  etag: 'W/"x"',
  hoje: '2026-10-18' as DataISO,
  fuso: 'America/Sao_Paulo',
  tenantId: 't1',
  filialId: 'f1',
  temWhatsapp: false,
  lojasApp: { android: false, ios: false },
  paraLink: null,
  ...dados,
});
