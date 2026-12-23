import { ApiProperty } from '@nestjs/swagger';
import type { Pagina } from '../../../common/dtos/paginacao-query.dto';
import { qrCodeDaFilialAtivo, type LiberacaoDeLinks } from '../../lojistas/domain/funcionalidades';
import type { EnderecoFilial } from '../domain/endereco';
import { urlPublicaDaFilial } from '../domain/url-publica';
import type { Filial } from '../models/filial.model';

export class EnderecoFilialView {
  @ApiProperty({ example: '01310100', description: 'Só os 8 dígitos' })
  cep!: string;
  logradouro!: string;
  numero!: string;
  // união com null: o plugin não resolve sozinho
  @ApiProperty({ type: String, nullable: true })
  complemento!: string | null;
  bairro!: string;
  cidade!: string;
  uf!: string;
}

/** Copia campo a campo: o model traz tenantId e timestamps, que não saem (RNF05). */
export function enderecoView(endereco: EnderecoFilial | null | undefined): EnderecoFilialView | null {
  if (!endereco) return null;
  return {
    cep: endereco.cep,
    logradouro: endereco.logradouro,
    numero: endereco.numero,
    complemento: endereco.complemento,
    bairro: endereco.bairro,
    cidade: endereco.cidade,
    uf: endereco.uf,
  };
}

export class FilialView {
  id!: string;
  nome!: string;
  /** null em filial anterior ao endereço estruturado. */
  @ApiProperty({ type: () => EnderecoFilialView, nullable: true })
  endereco!: EnderecoFilialView | null;
  fusoHorario!: string;
  codigoPublico!: string;
  /** RN44: a página pública desta filial mostra só o panfleto vigente. */
  sePanfleto!: boolean;
  /** RN62: +55DDDNÚMERO; null = sem botão de WhatsApp na página pública (RN63). */
  @ApiProperty({ type: String, nullable: true, example: '+5511987654321' })
  whatsapp!: string | null;
  /** RN62: o valor guardado; null = usa o texto padrão (o Flutter preenche o campo com ele). */
  @ApiProperty({ type: String, nullable: true })
  whatsappMensagem!: string | null;
  /** RN80: false = a página da filial e os links dela estão fora do ar. Sem liberação, sempre true (RN82). */
  qrCodeAtivo!: boolean;
  urlPublica!: string;
  criadaEm!: string;
  atualizadaEm!: string;
}

/** Nunca expõe tenantId nem deletedAt. */
export function filialView(
  filial: Filial,
  baseUrlPublica: string,
  funcionalidades: LiberacaoDeLinks,
): FilialView {
  return {
    id: filial.id,
    nome: filial.nome,
    endereco: enderecoView(filial.endereco),
    fusoHorario: filial.fusoHorario,
    codigoPublico: filial.codigoPublico,
    sePanfleto: filial.sePanfleto,
    whatsapp: filial.whatsapp ?? null,
    whatsappMensagem: filial.whatsappMensagem ?? null,
    qrCodeAtivo: qrCodeDaFilialAtivo(filial.qrcodeAtivo, funcionalidades),
    urlPublica: urlPublicaDaFilial(baseUrlPublica, filial.codigoPublico),
    criadaEm: filial.createdAt.toISOString(),
    atualizadaEm: filial.updatedAt.toISOString(),
  };
}

export function listaDeFiliaisView(
  resultado: { itens: Filial[]; total: number },
  pagina: number,
  porPagina: number,
  baseUrlPublica: string,
  funcionalidades: LiberacaoDeLinks,
): Pagina<FilialView> {
  return {
    itens: resultado.itens.map((f) => filialView(f, baseUrlPublica, funcionalidades)),
    total: resultado.total,
    pagina,
    porPagina,
  };
}
