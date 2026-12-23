import { Controller, Get } from '@nestjs/common';
import { ApiOperation } from '@nestjs/swagger';
import { TenantId } from '../../../common/decorators/tenant-id.decorator';
import { ApiPainel } from '../../../common/swagger/respostas.decorator';
import { FuncionalidadesService } from '../services/funcionalidades.service';
import { funcionalidadesView, type FuncionalidadesView } from '../views/funcionalidades.view';

@ApiPainel('Lojista')
@Controller('painel/lojista/funcionalidades')
export class FuncionalidadesController {
  constructor(private readonly funcionalidades: FuncionalidadesService) {}

  @Get()
  @ApiOperation({ summary: 'Funções liberadas para o lojista: link de produto e de categoria (RN72)' })
  async obter(@TenantId() tenantId: string): Promise<FuncionalidadesView> {
    return funcionalidadesView(await this.funcionalidades.obter(tenantId));
  }
}
