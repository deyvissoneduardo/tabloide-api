import { ApiProperty } from '@nestjs/swagger';
import { urlPublicaDaFilial, urlPublicaDoLink } from '../../filiais/domain/url-publica';
import { SITUACOES_LINK, type SituacaoLink } from '../domain/situacao-link';
import { TIPOS_LINK, type TipoLink } from '../domain/tipo-link';

/** Linha da consulta da lista: o link com nome e situação do item, inclusive vencido ou excluído. */
export interface LinhaLink {
  codigo: string;
  tipo: TipoLink;
  nome: string;
  situacao: SituacaoLink;
  ativo: boolean;
  acessos: number;
}

export class QrCodeDaFilialView {
  nome!: string;
  url!: string;
  ativo!: boolean;
}

export class LinkGerenciadoView {
  codigo!: string;
  @ApiProperty({ enum: TIPOS_LINK })
  tipo!: TipoLink;
  nome!: string;
  @ApiProperty({ enum: SITUACOES_LINK })
  situacao!: SituacaoLink;
  ativo!: boolean;
  url!: string;
  acessos!: number;
}

export class ListaDeLinksView {
  /** Vem em toda página; fora do total e da busca. */
  filial!: QrCodeDaFilialView;
  @ApiProperty({ type: () => [LinkGerenciadoView] })
  itens!: LinkGerenciadoView[];
  total!: number;
  pagina!: number;
  porPagina!: number;
}

export class LoteDeLinksView {
  /** Quantos mudaram de estado, contando o da filial. */
  alterados!: number;
}

export function qrCodeDaFilialView(
  filial: { nome: string; codigoPublico: string },
  ativo: boolean,
  baseUrlPublica: string,
): QrCodeDaFilialView {
  return { nome: filial.nome, url: urlPublicaDaFilial(baseUrlPublica, filial.codigoPublico), ativo };
}

export function linkGerenciadoView(
  linha: LinhaLink,
  baseUrlPublica: string,
  codigoFilial: string,
): LinkGerenciadoView {
  return {
    codigo: linha.codigo,
    tipo: linha.tipo,
    nome: linha.nome,
    situacao: linha.situacao,
    ativo: linha.ativo,
    url: urlPublicaDoLink(baseUrlPublica, codigoFilial, linha.codigo),
    acessos: linha.acessos,
  };
}
