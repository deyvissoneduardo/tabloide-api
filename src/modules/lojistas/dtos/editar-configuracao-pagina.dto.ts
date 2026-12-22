import { applyDecorators } from '@nestjs/common';
import { ApiHideProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsObject,
  IsString,
  Length,
  Matches,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { CorMaiuscula, NormalizarEspacos } from '../../../common/validators/transformacoes';
import { AoMenosUmCampo, COR_HEX, MENSAGEM_COR } from '../../../common/validators/validadores';
import { LIMITE_DESCRICAO_BANNER, LIMITE_NOME_BANNER } from '../domain/configuracao-pagina';
import { LIMITE_LINK_LOJA, REGEX_LINK_LOJA, type LojaApp } from '../domain/lojas-app';

const preenchido = (_o: object, valor: unknown) => valor !== null && valor !== undefined;

/** #RRGGBB (vira maiúscula) ou null (= padrão, RN48). Ausente = mantém. */
const CorOpcional = () =>
  applyDecorators(
    ApiPropertyOptional({ type: String, nullable: true, example: '#C8102E' }),
    CorMaiuscula(),
    ValidateIf(preenchido),
    Matches(COR_HEX, { message: MENSAGEM_COR }),
  );

/** RN68: link da loja oficial, guardado como digitado (só trim); null remove. Ausente = mantém. */
const LinkLojaOpcional = (loja: LojaApp, nomeDaLoja: string, example: string) =>
  applyDecorators(
    ApiPropertyOptional({ type: String, nullable: true, maxLength: LIMITE_LINK_LOJA, example }),
    Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)),
    ValidateIf(preenchido),
    MaxLength(LIMITE_LINK_LOJA, { message: `O link pode ter até ${LIMITE_LINK_LOJA} caracteres.` }),
    Matches(REGEX_LINK_LOJA[loja], { message: `Informe o link do aplicativo na ${nomeDaLoja}.` }),
  );

/** Objeto aninhado opcional: null é recusado (ausente = mantém). */
const Aninhado = (classe: () => new () => object, mensagem: string) =>
  applyDecorators(
    ValidateIf((_o: object, valor: unknown) => valor !== undefined),
    IsObject({ message: mensagem }),
    ValidateNested(),
    Type(classe),
  );

export class EditarBannerDto {
  /** RN46: liga/desliga o banner. null é recusado. */
  @ValidateIf((_o: object, valor: unknown) => valor !== undefined)
  @IsBoolean({ message: 'exibir deve ser verdadeiro ou falso.' })
  exibir?: boolean;

  /** Nome próprio do banner; null remove. */
  @ApiPropertyOptional({ type: String, nullable: true, maxLength: LIMITE_NOME_BANNER })
  @NormalizarEspacos()
  @ValidateIf(preenchido)
  @IsString({ message: `O nome do banner precisa ter de 1 a ${LIMITE_NOME_BANNER} caracteres.` })
  @Length(1, LIMITE_NOME_BANNER, {
    message: `O nome do banner precisa ter de 1 a ${LIMITE_NOME_BANNER} caracteres.`,
  })
  nome?: string | null;

  /** Texto → campanha DESCRICAO (substitui a foto); null remove a descrição (a foto fica). */
  @ApiPropertyOptional({ type: String, nullable: true, maxLength: LIMITE_DESCRICAO_BANNER })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @ValidateIf(preenchido)
  @IsString({ message: `A descrição precisa ter de 1 a ${LIMITE_DESCRICAO_BANNER} caracteres.` })
  @Length(1, LIMITE_DESCRICAO_BANNER, {
    message: `A descrição precisa ter de 1 a ${LIMITE_DESCRICAO_BANNER} caracteres.`,
  })
  descricao?: string | null;
}

/** RN48: qualquer subconjunto das 10 cores. */
export class EditarCoresDto {
  @CorOpcional() primaria?: string | null;
  @CorOpcional() secundaria?: string | null;
  @CorOpcional() texto?: string | null;
  @CorOpcional() textoSuave?: string | null;
  @CorOpcional() fundoCartao?: string | null;
  @CorOpcional() fundoPagina?: string | null;
  @CorOpcional() neutra?: string | null;
  @CorOpcional() sobreCor?: string | null;
  @CorOpcional() fundoBanner?: string | null;
  @CorOpcional() categoria?: string | null;
}

/** RN67: campo de loja não liberada, até null, é recusado com FUNCIONALIDADE_NAO_LIBERADA. */
export class EditarLojasAppDto {
  @LinkLojaOpcional('android', 'Google Play', 'https://play.google.com/store/apps/details?id=br.com.loja')
  android?: string | null;

  @LinkLojaOpcional('ios', 'App Store', 'https://apps.apple.com/br/app/loja/id1234567890')
  ios?: string | null;
}

/** Todos opcionais, ao menos um; ausente = mantém. */
export class EditarConfiguracaoPaginaDto {
  @Aninhado(() => EditarBannerDto, 'banner deve ser um objeto.')
  banner?: EditarBannerDto;

  /** RN47: false = grade única, sem o nome das categorias. null é recusado. */
  @ValidateIf((_o: object, valor: unknown) => valor !== undefined)
  @IsBoolean({ message: 'exibirNomeCategoria deve ser verdadeiro ou falso.' })
  exibirNomeCategoria?: boolean;

  @Aninhado(() => EditarCoresDto, 'cores deve ser um objeto.')
  cores?: EditarCoresDto;

  @Aninhado(() => EditarLojasAppDto, 'lojasApp deve ser um objeto.')
  lojasApp?: EditarLojasAppDto;

  @AoMenosUmCampo()
  @ApiHideProperty()
  readonly corpo?: never;
}
