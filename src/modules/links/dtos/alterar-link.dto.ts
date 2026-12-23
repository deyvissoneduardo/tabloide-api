import { IsBoolean } from 'class-validator';

/** Só liga e desliga: código ou endereço no corpo é recusado (RN79). */
export class AlterarLinkDto {
  @IsBoolean({ message: 'ativo deve ser true ou false.' })
  ativo!: boolean;
}
