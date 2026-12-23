import { IsOptional, IsString, Length } from 'class-validator';
import { PaginacaoQueryDto } from '../../../common/dtos/paginacao-query.dto';
import { TextoOpcional } from '../../../common/validators/transformacoes';

export class ListarLinksQueryDto extends PaginacaoQueryDto {
  /** Sem acento e sem diferenciar maiúsculas (D4.2). */
  @TextoOpcional()
  @IsOptional()
  @IsString()
  @Length(1, 60, { message: 'A busca deve ter até 60 caracteres.' })
  busca?: string;
}
