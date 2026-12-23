import { IsBoolean, IsString, Length, ValidateIf } from 'class-validator';
import { NormalizarEspacos } from '../../../common/validators/transformacoes';

export class CriarCategoriaDto {
  @NormalizarEspacos()
  @IsString({ message: 'Informe o nome da categoria.' })
  @Length(1, 80, { message: 'O nome da categoria deve ter de 1 a 80 caracteres.' })
  nome!: string;

  /** RN73: link e QR Code próprios; ausente = desligado no cadastro e mantém na edição (RN72 exige a liberação). */
  @ValidateIf((o: CriarCategoriaDto) => o.linkAtivo !== undefined)
  @IsBoolean({ message: 'linkAtivo deve ser true ou false.' })
  linkAtivo?: boolean;
}
