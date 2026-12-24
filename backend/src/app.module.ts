import { ContaModule } from './minha-conta/conta.module.js';
import { Module } from '@nestjs/common';
import { RecuperacaoModule } from './recuperacao-senha/recuperacao.module.js';
import { OperacionaisModule } from './operacionais/operacionais.module.js';
import { APP_FILTER } from '@nestjs/core';
import { ApplicationExceptionFilter } from './common/errors/application-exception.filter.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { HealthController } from './health.controller.js';
import { DatabaseModule } from './database/database.module.js';
import { EmpresasModule } from './empresas/empresas.module.js';
import { AuthModule } from './auth/auth.module.js';
import { AuthorizationModule } from './authorization/authorization.module.js';
import { AdministradoresModule } from './administradores/administradores.module.js';
import { SuperAdminDashboardModule } from './super-admin-dashboard/super-admin-dashboard.module.js';
import { CategoriasModule } from './categorias/categorias.module.js';
import { ProdutosModule } from './produtos/produtos.module.js';
import { EstoqueModule } from './estoque/estoque.module.js';
import { UnidadesFisicasModule } from './unidades-fisicas/unidades-fisicas.module.js';
import { LocaisModule } from './locais/locais.module.js';
import { OrdensServicoModule } from './ordens-servico/ordens-servico.module.js';
import { EmpresaDashboardModule } from './empresa-dashboard/empresa-dashboard.module.js';
import { CaixaModule } from './caixa/caixa.module.js';
import { VendasModule } from './vendas/vendas.module.js';
import { ClientesModule } from './clientes/clientes.module.js';
import { OrcamentosModule } from './orcamentos/orcamentos.module.js';
import { WhiteLabelModule } from './white-label/white-label.module.js';

@Module({
  imports: [
    ContaModule,
    RecuperacaoModule,
    OperacionaisModule,
    DatabaseModule,
    EmpresasModule,
    AuthModule,
    AuthorizationModule,
    AdministradoresModule,
    SuperAdminDashboardModule,
    CategoriasModule,
    ProdutosModule,
    EstoqueModule,
    LocaisModule,
    EmpresaDashboardModule,
    UnidadesFisicasModule,
    OrdensServicoModule,
    CaixaModule,
    VendasModule,
    ClientesModule,
    OrcamentosModule,
    WhiteLabelModule,
  ],
  controllers: [AppController, HealthController],
  providers: [
    AppService,
    { provide: APP_FILTER, useClass: ApplicationExceptionFilter },
  ],
})
export class AppModule {}
