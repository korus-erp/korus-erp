import { Injectable } from '@nestjs/common';
import { GlobalTransactionExecutor } from '../database/transaction-executors.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import {
  LoginRateLimitRepository,
  type LoginAdmission,
  type LoginMetric,
  type LoginPurgeResult,
} from './login-rate-limit.repository.js';

@Injectable()
export class PrismaLoginRateLimitRepository extends LoginRateLimitRepository {
  constructor(private readonly transactions: GlobalTransactionExecutor) {
    super();
  }
  admit(
    keys: string[],
    limits: number[],
    windows: number[],
  ): Promise<LoginAdmission> {
    return this.transactions.execute(
      prismaTransactionOperation(async (tx) => {
        const [row] = await tx.$queryRaw<
          Array<{ receipt: string | null; retry_after: number }>
        >`
        SELECT * FROM public.korus_login_admitir(${keys}::text[], ${limits}::integer[], ${windows}::integer[])
      `;
        if (!row || (!row.receipt && !(row.retry_after > 0)))
          throw new Error('Admissão indisponível.');
        return { receipt: row.receipt, retryAfter: row.retry_after };
      }),
    );
  }
  purge() {
    return this.transactions.execute(
      prismaTransactionOperation(async (tx) => {
        const [row] = await tx.$queryRaw<
          Array<{
            result: LoginPurgeResult;
          }>
        >`
        SELECT public.korus_login_expurgar(500) AS result
      `;
        if (
          !row ||
          typeof row.result.remaining !== 'boolean' ||
          typeof row.result.contended !== 'boolean'
        )
          throw new Error('Expurgo indisponível ou migration pendente.');
        return row.result;
      }),
    );
  }
  metrics(values: LoginMetric[]) {
    return this.transactions.execute(
      prismaTransactionOperation(async (tx) => {
        await tx.$queryRaw`SELECT public.korus_login_telemetria(${JSON.stringify(values)}::jsonb)`;
      }),
    );
  }
}
