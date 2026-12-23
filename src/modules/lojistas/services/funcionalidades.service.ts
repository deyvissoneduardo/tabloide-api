import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import type { Transaction } from 'sequelize';
import { normalizarFuncionalidades, type Funcionalidades } from '../domain/funcionalidades';
import { LojistaAtivacao } from '../models/lojista-ativacao.model';

/** O que o administrador liberou para o lojista (RN67, RN72). Lido do banco a cada chamada: sem cache. */
@Injectable()
export class FuncionalidadesService {
  constructor(@InjectModel(LojistaAtivacao) private readonly ativacaoModel: typeof LojistaAtivacao) {}

  async obter(tenantId: string, transaction?: Transaction): Promise<Funcionalidades> {
    const ativacao = await this.ativacaoModel.findOne({
      where: { lojistaId: tenantId },
      attributes: ['lojistaId', 'funcionalidades'],
      transaction,
    });
    return normalizarFuncionalidades(ativacao?.funcionalidades);
  }
}
