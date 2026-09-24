import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { HealthController } from './health.controller.js';
import { DatabaseModule } from './database/database.module.js';
import { EmpresasModule } from './empresas/empresas.module.js';

@Module({
  imports: [DatabaseModule, EmpresasModule],
  controllers: [AppController, HealthController],
  providers: [AppService],
})
export class AppModule {}
