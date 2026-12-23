import { IsIn, IsOptional } from 'class-validator';

export class EtiquetaQueryDto {
  /** 1 = imprime o preço (só produto, RN78). */
  @IsOptional()
  @IsIn(['0', '1'], { message: 'preco deve ser 0 ou 1' })
  preco: '0' | '1' = '0';
}
