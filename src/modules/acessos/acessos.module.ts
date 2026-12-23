import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { FiliaisModule } from '../filiais/filiais.module';
import { AcessosPanfletosController } from './controllers/acessos-panfletos.controller';
import { AcessosController } from './controllers/acessos.controller';
import { AcessoFilial } from './models/acesso-filial.model';
import { AcessosPanfletosService } from './services/acessos-panfletos.service';
import { AcessosQuery } from './services/acessos.query';
import { RegistroAcessosLinkService } from './services/registro-acessos-link.service';
import { RegistroAcessosService } from './services/registro-acessos.service';
import { RegistroCliquesLojaAppService } from './services/registro-cliques-loja-app.service';
import { RegistroCliquesWhatsappService } from './services/registro-cliques-whatsapp.service';
import { ResumoAcessosService } from './services/resumo-acessos.service';

/** Painel de acessos (RN50–RN58) e cliques no WhatsApp (RN64–RN66) e nas lojas de aplicativos (RN70, RN71): contagem na página pública e indicadores no painel. */
@Module({
  imports: [SequelizeModule.forFeature([AcessoFilial]), FiliaisModule],
  controllers: [AcessosController, AcessosPanfletosController],
  providers: [
    RegistroAcessosService,
    RegistroAcessosLinkService,
    RegistroCliquesWhatsappService,
    RegistroCliquesLojaAppService,
    AcessosQuery,
    ResumoAcessosService,
    AcessosPanfletosService,
  ],
  exports: [
    RegistroAcessosService,
    RegistroAcessosLinkService,
    RegistroCliquesWhatsappService,
    RegistroCliquesLojaAppService,
  ],
})
export class AcessosModule {}
