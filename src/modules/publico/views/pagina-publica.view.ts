import { ApiProperty } from '@nestjs/swagger';
import { ApiDataISO } from '../../../common/swagger/data-iso.decorator';
import type { DataISO } from '../../../common/utils/date-only';
import { mensagemWhatsappEfetiva, numeroParaWaMe } from '../../filiais/domain/whatsapp-filial';
import { EnderecoFilialView, enderecoView } from '../../filiais/views/filial.view';
import { TIPOS_LINK, type TipoLink } from '../../links/domain/tipo-link';
import type { LinkDaPagina } from '../domain/montar-link';
import type {
  AparenciaDaPagina,
  CategoriaDaPagina,
  PaginaPublica,
  ProdutoRow,
} from '../domain/montar-pagina';

export class ProdutoPublicoJson {
  nome!: string;
  quantidade?: string;
  descricao?: string;
  observacao?: string;
  precoPromocionalCentavos!: number;
  precoOriginalCentavos?: number;
  fotoUrl?: string;
  @ApiDataISO({ obrigatorio: false })
  validoAte?: DataISO;
}

/** RN69: cada chave só existe com a loja liberada e com link. */
export class LojasAppPublicasJson {
  @ApiProperty({ required: false, example: 'https://play.google.com/store/apps/details?id=br.com.loja' })
  android?: string;
  @ApiProperty({ required: false, example: 'https://apps.apple.com/br/app/loja/id1234567890' })
  ios?: string;
}

export class LojistaPublicoJson {
  nome!: string;
  logoUrl!: string | null;
  /** Valor cru escolhido (null = padrão), mantido para o React antigo; use aparencia.cores. */
  corPrimaria!: string | null;
  corSecundaria!: string | null;
  /** RN69: botões das lojas de aplicativos; ausente = nenhum. */
  lojasApp?: LojasAppPublicasJson;
}

/** RN48: sempre as 10 cores, já resolvidas (#RRGGBB). */
export class CoresPublicasJson {
  @ApiProperty({ example: '#C8102E' }) primaria!: string;
  @ApiProperty({ example: '#996B00' }) secundaria!: string;
  @ApiProperty({ example: '#1F1F1F' }) texto!: string;
  @ApiProperty({ example: '#5C5C5C' }) textoSuave!: string;
  @ApiProperty({ example: '#FFFFFF' }) fundoCartao!: string;
  @ApiProperty({ example: '#F3F4F6' }) fundoPagina!: string;
  @ApiProperty({ example: '#EEEEEE' }) neutra!: string;
  @ApiProperty({ example: '#FFFFFF' }) sobreCor!: string;
  @ApiProperty({ example: '#0B3D91' }) fundoBanner!: string;
  @ApiProperty({ example: '#C8102E' }) categoria!: string;
}

/** FOTO (16:9) ou DESCRICAO. */
export class CampanhaPublicaJson {
  @ApiProperty({ enum: ['FOTO', 'DESCRICAO'] })
  tipo!: 'FOTO' | 'DESCRICAO';
  /** Só em FOTO. */
  fotoUrl?: string;
  /** Só em DESCRICAO. */
  descricao?: string;
}

/** RN46: chaves ausentes quando não há valor; {} = só a faixa na cor fundoBanner. */
export class BannerPublicoJson {
  nome?: string;
  logoUrl?: string;
  campanha?: CampanhaPublicaJson;
}

export class AparenciaPublicaJson {
  cores!: CoresPublicasJson;
  /** RN47: false = grade única, sem nome, contador nem barra da categoria. */
  exibirNomeCategoria!: boolean;
  /** null com o banner desligado ou com o panfleto em exibição (RN46, RN44). */
  @ApiProperty({ type: () => BannerPublicoJson, nullable: true })
  banner!: BannerPublicoJson | null;
}

/** RN63: botão flutuante; o front monta https://wa.me/<numero>?text=<mensagem>. */
export class WhatsappPublicoJson {
  /** Sem o "+", pronto para o wa.me (D4). */
  @ApiProperty({ example: '5511987654321' })
  numero!: string;
  /** Já resolvida: a da filial ou o texto padrão (D2). Pode ter quebras de linha. */
  mensagem!: string;
}

export class FilialPublicaJson {
  nome!: string;
  /** null em filial anterior ao endereço estruturado. */
  @ApiProperty({ type: () => EnderecoFilialView, nullable: true })
  endereco!: EnderecoFilialView | null;
  /** RN63: só quando a filial tem WhatsApp; ausente = sem botão. */
  whatsapp?: WhatsappPublicoJson;
}

export class PanfletoPublicoJson {
  /** RN13: imagem (WebP) ou PDF de 1 página. */
  tipo!: 'IMAGEM' | 'PDF';
  arquivoUrl!: string;
  /** IMAGEM: px; PDF: pontos (1/72") da página 1, arredondados. */
  largura!: number;
  altura!: number;
  @ApiDataISO({ obrigatorio: false })
  validoAte?: DataISO;
}

export class CategoriaPublicaJson {
  nome!: string;
  produtos!: ProdutoPublicoJson[];
}

/** Categorias na ordem do lojista (RN30, RN45); vazia quando o panfleto é exibido (RN44). */
export class EstruturaPublicaJson {
  categorias!: CategoriaPublicaJson[];
}

/** RN74/RN75: o item do link aberto. Fora do ar, sem motivo nem nome. */
export class LinkPublicoJson {
  @ApiProperty({ enum: TIPOS_LINK })
  tipo!: TipoLink;
  disponivel!: boolean;
  /** Só com disponivel = true. Produto: 1 categoria com 1 produto. */
  categorias?: CategoriaPublicaJson[];
}

export class PaginaPublicaJson {
  lojista!: LojistaPublicoJson;
  /** RN44: a escolha da filial; a API já aplicou a regra em panfleto e estrutura. */
  sePanfleto!: boolean;
  filial!: FilialPublicaJson;
  /** Só quando sePanfleto e há panfleto vigente; senão null. */
  // união com null: o plugin não resolve sozinho
  @ApiProperty({ type: () => PanfletoPublicoJson, nullable: true })
  panfleto!: PanfletoPublicoJson | null;
  estrutura!: EstruturaPublicaJson;
  aparencia!: AparenciaPublicaJson;
  @ApiDataISO()
  hoje!: DataISO;
  geradoEm?: string;
  /** Só com ?link de um link ligado e liberado desta filial (RN74–RN76). */
  link?: LinkPublicoJson;
}

type UrlPublica = (caminho: string) => string;

/** Inclui a chave só quando há valor: payload menor (RNF02) e nada de null a tratar no front. */
const seHouver = <K extends string, V>(chave: K, valor: V | null | undefined) =>
  (valor === null || valor === undefined ? {} : { [chave]: valor }) as Partial<Record<K, V>>;

function produtoJson(p: ProdutoRow, url: UrlPublica): ProdutoPublicoJson {
  return {
    nome: p.nome,
    ...seHouver('quantidade', p.quantidade),
    ...seHouver('descricao', p.descricao),
    ...seHouver('observacao', p.observacao),
    precoPromocionalCentavos: p.precoPromocionalCentavos,
    ...seHouver('precoOriginalCentavos', p.precoOriginalCentavos),
    ...seHouver('fotoUrl', p.fotoPath === null ? null : url(p.fotoPath)),
    ...seHouver('validoAte', p.dataLimite),
  };
}

const categoriasJson = (categorias: CategoriaDaPagina[], url: UrlPublica): CategoriaPublicaJson[] =>
  categorias.map((c) => ({ nome: c.nome, produtos: c.produtos.map((p) => produtoJson(p, url)) }));

export function linkPublicoView(link: LinkDaPagina, url: UrlPublica): LinkPublicoJson {
  if (!link.disponivel) return { tipo: link.tipo, disponivel: false };
  return { tipo: link.tipo, disponivel: true, categorias: categoriasJson(link.categorias, url) };
}

function aparenciaJson(aparencia: AparenciaDaPagina, url: UrlPublica): AparenciaPublicaJson {
  const { banner } = aparencia;
  const campanha = banner?.campanha ?? null;
  return {
    cores: { ...aparencia.cores },
    exibirNomeCategoria: aparencia.exibirNomeCategoria,
    banner: banner && {
      ...seHouver('nome', banner.nome),
      ...seHouver('logoUrl', banner.logoPath === null ? null : url(banner.logoPath)),
      ...seHouver<'campanha', CampanhaPublicaJson>(
        'campanha',
        campanha &&
          (campanha.tipo === 'FOTO'
            ? { tipo: 'FOTO', fotoUrl: url(campanha.fotoPath) }
            : { tipo: 'DESCRICAO', descricao: campanha.descricao }),
      ),
    },
  };
}

/**
 * Só o que a página precisa (RNF05): nenhum id, tenant, fuso, status, path de storage nem
 * timestamp interno. geradoEm entra depois, fora do cálculo do ETag.
 */
export function paginaPublicaView(
  pagina: PaginaPublica,
  sePanfleto: boolean,
  url: UrlPublica,
  hoje: DataISO,
): PaginaPublicaJson {
  const { filial, panfleto } = pagina;
  return {
    lojista: {
      nome: filial.lojista.nomeFantasia,
      logoUrl: filial.lojista.logoPath === null ? null : url(filial.lojista.logoPath),
      corPrimaria: pagina.aparencia.coresEscolhidas.primaria,
      corSecundaria: pagina.aparencia.coresEscolhidas.secundaria,
      ...seHouver('lojasApp', Object.keys(pagina.lojasApp).length > 0 ? { ...pagina.lojasApp } : null),
    },
    sePanfleto,
    filial: {
      nome: filial.nome,
      endereco: enderecoView(filial.endereco),
      // RN63/D3: a mensagem guardada só sai com número; o WhatsApp do lojista nunca é usado
      ...seHouver<'whatsapp', WhatsappPublicoJson>(
        'whatsapp',
        filial.whatsapp
          ? {
              numero: numeroParaWaMe(filial.whatsapp),
              mensagem: mensagemWhatsappEfetiva(filial.whatsappMensagem),
            }
          : null,
      ),
    },
    panfleto: panfleto && {
      tipo: panfleto.tipoArquivo,
      arquivoUrl: url(panfleto.imagemPath),
      largura: panfleto.imagemLargura,
      altura: panfleto.imagemAltura,
      ...seHouver('validoAte', panfleto.dataLimite),
    },
    estrutura: {
      categorias: categoriasJson(pagina.categorias, url),
    },
    aparencia: aparenciaJson(pagina.aparencia, url),
    hoje,
  };
}
