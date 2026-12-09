import { ApiHideProperty, ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsObject,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  NormalizarEspacos,
  TextoOpcionalMultilinha,
  WhatsappOpcional,
} from '../../../common/validators/transformacoes';
import { AoMenosUmCampo, IsWhatsappBr } from '../../../common/validators/validadores';
import { MENSAGEM_TAMANHO_WHATSAPP, WHATSAPP_MENSAGEM_MAX } from '../domain/whatsapp-filial';
import { EnderecoFilialDto } from './endereco-filial.dto';

/** codigoPublico não é editável (RN39): campo desconhecido é recusado pelo forbidNonWhitelisted. */
export class EditarFilialDto {
  @NormalizarEspacos()
  @IsOptional()
  @IsString({ message: 'nome deve ter até 120 caracteres' })
  @Length(1, 120, { message: 'nome não pode ficar vazio e deve ter até 120 caracteres' })
  nome?: string;

  /** Vem inteiro e substitui o endereço atual; null é recusado (não há como remover o endereço). */
  @ValidateIf((o: EditarFilialDto) => o.endereco !== undefined)
  @IsObject({ message: 'endereço deve ser um objeto' })
  @ValidateNested()
  @Type(() => EnderecoFilialDto)
  endereco?: EnderecoFilialDto;

  @IsOptional()
  @IsString({ message: 'fusoHorario deve ser texto' })
  @MaxLength(64, { message: 'fusoHorario deve ter até 64 caracteres' })
  fusoHorario?: string;

  /** RN44: true = a página pública desta filial mostra só o panfleto vigente. null é recusado. */
  @ValidateIf((o: EditarFilialDto) => o.sePanfleto !== undefined)
  @IsBoolean({ message: 'sePanfleto deve ser verdadeiro ou falso.' })
  sePanfleto?: boolean;

  /** RN62: null ou "" remove o número (a página deixa de mostrar o botão); a mensagem fica (D3). */
  @WhatsappOpcional(null)
  @ValidateIf((o: EditarFilialDto) => o.whatsapp !== undefined && o.whatsapp !== null)
  @IsWhatsappBr()
  @ApiProperty({ type: String, nullable: true, required: false })
  whatsapp?: string | null;

  /** RN62: null, "" ou só espaços voltam ao texto padrão. */
  @TextoOpcionalMultilinha(null)
  @ValidateIf((o: EditarFilialDto) => o.whatsappMensagem !== undefined && o.whatsappMensagem !== null)
  @IsString({ message: MENSAGEM_TAMANHO_WHATSAPP })
  @MaxLength(WHATSAPP_MENSAGEM_MAX, { message: MENSAGEM_TAMANHO_WHATSAPP })
  @ApiProperty({ type: String, nullable: true, required: false, maxLength: WHATSAPP_MENSAGEM_MAX })
  whatsappMensagem?: string | null;

  @AoMenosUmCampo()
  @ApiHideProperty()
  readonly corpo?: never;
}
