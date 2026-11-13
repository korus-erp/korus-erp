import {
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { PrismaClient } from '../generated/prisma/client.js';
import type { Prisma } from '../generated/prisma/client.js';
import { DatabaseConfig } from './database-config.js';

type PrismaServiceConfig = Pick<DatabaseConfig, 'url'> & {
  readonly poolMax?: number;
};

@Injectable()
export class PrismaService implements OnModuleInit, OnModuleDestroy {
  private readonly pool: Pool;
  private readonly client: PrismaClient;

  constructor(@Inject(DatabaseConfig) config: PrismaServiceConfig) {
    this.pool = new Pool({
      connectionString: config.url,
      ...(config.poolMax === undefined ? {} : { max: config.poolMax }),
    });
    this.client = new PrismaClient({ adapter: new PrismaPg(this.pool) });
  }

  async onModuleInit(): Promise<void> {
    await this.client.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.client.$disconnect();
    } finally {
      await this.pool.end();
    }
  }

  executeTransaction<T>(
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
    options?: { readonly isolationLevel?: Prisma.TransactionIsolationLevel },
  ): Promise<T> {
    return this.client.$transaction(operation, options);
  }
}
