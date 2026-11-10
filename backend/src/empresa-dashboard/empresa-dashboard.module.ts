import { Module } from '@nestjs/common';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import {
  EmpresaDashboardController,
  EmpresaDashboardConsolidadoController,
} from './empresa-dashboard.controller.js';
import { EmpresaDashboardRepository } from './empresa-dashboard.repository.js';
import { PrismaEmpresaDashboardRepository } from './empresa-dashboard.repository.prisma.js';
import { EmpresaDashboardService } from './empresa-dashboard.service.js';

@Module({
  imports: [AuthorizationModule],
  controllers: [
    EmpresaDashboardController,
    EmpresaDashboardConsolidadoController,
  ],
  providers: [
    EmpresaDashboardService,
    {
      provide: EmpresaDashboardRepository,
      useClass: PrismaEmpresaDashboardRepository,
    },
  ],
})
export class EmpresaDashboardModule {}
