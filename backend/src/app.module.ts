import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { HealthController } from './health.controller.js';
import { DatabaseModule } from './database/database.module.js';
import { EmpresasModule } from './empresas/empresas.module.js';
import { AuthModule } from './auth/auth.module.js';
import { AuthorizationModule } from './authorization/authorization.module.js';

@Module({
  imports: [DatabaseModule, EmpresasModule, AuthModule, AuthorizationModule],
  controllers: [AppController, HealthController],
  providers: [AppService],
})
export class AppModule {}
