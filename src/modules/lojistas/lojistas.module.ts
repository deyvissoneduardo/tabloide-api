import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SequelizeModule } from '@nestjs/sequelize';
import type { Env } from '../../config/env.schema';
import { Filial } from '../filiais/models/filial.model';
import { MidiaModule } from '../midia/midia.module';
import { ConfiguracaoPaginaController } from './controllers/configuracao-pagina.controller';
import { FuncionalidadesController } from './controllers/funcionalidades.controller';
import { IdentidadeController } from './controllers/identidade.controller';
import { PainelLojistaController } from './controllers/painel-lojista.controller';
import { LojistaAtivacao } from './models/lojista-ativacao.model';
import { Lojista } from './models/lojista.model';
import { ConfiguracaoPaginaService } from './services/configuracao-pagina.service';
import { FuncionalidadesService } from './services/funcionalidades.service';
import { IdentidadeService } from './services/identidade.service';
import { LojistasService } from './services/lojistas.service';
import { SenhaService } from './services/senha.service';
import { StatusLojistaCache } from './services/status-lojista.cache';

@Module({
  imports: [SequelizeModule.forFeature([Lojista, LojistaAtivacao, Filial]), MidiaModule],
  controllers: [
    PainelLojistaController,
    IdentidadeController,
    ConfiguracaoPaginaController,
    FuncionalidadesController,
  ],
  providers: [
    LojistasService,
    SenhaService,
    IdentidadeService,
    ConfiguracaoPaginaService,
    FuncionalidadesService,
    {
      provide: StatusLojistaCache,
      inject: [ConfigService, LojistasService],
      useFactory: (config: ConfigService<Env, true>, lojistas: LojistasService) =>
        new StatusLojistaCache(config.get('TENANT_STATUS_CACHE_TTL_MS', { infer: true }), (tenantId) =>
          lojistas.obterStatus(tenantId),
        ),
    },
  ],
  exports: [LojistasService, FuncionalidadesService, SenhaService, StatusLojistaCache],
})
export class LojistasModule {}
