import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { Categoria } from '../categorias/models/categoria.model';
import { FiliaisModule } from '../filiais/filiais.module';
import { LojistasModule } from '../lojistas/lojistas.module';
import { Lojista } from '../lojistas/models/lojista.model';
import { MidiaModule } from '../midia/midia.module';
import { Produto } from '../produtos/models/produto.model';
import { LinksController } from './controllers/links.controller';
import { LinkItem } from './models/link-item.model';
import { EtiquetaService } from './services/etiqueta.service';
import { GerenciarLinksService } from './services/gerenciar-links.service';
import { LinksService } from './services/links.service';

/**
 * Link e QR Code por produto e por categoria (RN72–RN83). De produtos e categorias, só os models: os
 * services deles é que dependem deste módulo.
 */
@Module({
  imports: [
    SequelizeModule.forFeature([LinkItem, Produto, Categoria, Lojista]),
    FiliaisModule,
    LojistasModule,
    MidiaModule,
  ],
  controllers: [LinksController],
  providers: [LinksService, GerenciarLinksService, EtiquetaService],
  exports: [LinksService],
})
export class LinksModule {}
