import { Module } from '@nestjs/common';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { SuperAdminDashboardController } from './super-admin-dashboard.controller.js';
import { SuperAdminDashboardRepository } from './super-admin-dashboard.repository.js';
import { PrismaSuperAdminDashboardRepository } from './super-admin-dashboard.repository.prisma.js';
import { SuperAdminDashboardService } from './super-admin-dashboard.service.js';

@Module({
  imports: [AuthorizationModule, DatabaseModule],
  controllers: [SuperAdminDashboardController],
  providers: [
    SuperAdminDashboardService,
    {
      provide: SuperAdminDashboardRepository,
      useClass: PrismaSuperAdminDashboardRepository,
    },
  ],
})
export class SuperAdminDashboardModule {}