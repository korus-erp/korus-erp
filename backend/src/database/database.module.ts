import { Module } from '@nestjs/common';
import { DatabaseConfig } from './database-config.js';
import { PrismaService } from './prisma.service.js';

@Module({
  providers: [
    { provide: DatabaseConfig, useFactory: () => new DatabaseConfig() },
    PrismaService,
  ],
  exports: [PrismaService],
})
export class DatabaseModule {}
