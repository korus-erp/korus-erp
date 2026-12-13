import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { Pool } from 'pg';
import { StartupConfigurationError } from '../config/startup-configuration.error.js';

@Injectable()
export class ExpirarVendasService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ExpirarVendasService.name);
  private timer?: ReturnType<typeof setInterval>;
  private processamento?: Promise<number>;
  private pool?: Pool;

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    const url = process.env.VENDAS_EXPIRACAO_DATABASE_URL;
    if (!url) {
      if (process.env.NODE_ENV === 'production')
        throw new StartupConfigurationError(
          'Conexão técnica de expiração obrigatória.',
        );
      this.logger.warn('Expiração automática sem conexão técnica configurada.');
      return;
    }
    this.conectar(url);
    const iniciar = () => {
      void this.executar().catch(() =>
        this.logger.error(
          'Falha na expiração de vendas. Nova tentativa no próximo ciclo.',
        ),
      );
    };
    iniciar();
    this.timer = setInterval(iniciar, 60000);
    this.timer.unref();
  }

  conectar(url: string) {
    const config = URL.parse(url);
    if (
      !config ||
      !['postgresql:', 'postgres:'].includes(config.protocol) ||
      !config.username ||
      !config.password ||
      ['korus_runtime', 'korus_migrator', 'postgres'].includes(config.username)
    )
      throw new StartupConfigurationError(
        'Conexão técnica de expiração inválida.',
      );
    this.pool = new Pool({
      connectionString: url,
      max: 1,
      connectionTimeoutMillis: 5000,
    });
    this.pool.on('error', () =>
      this.logger.error('Conexão de expiração indisponível.'),
    );
  }

  executar() {
    this.processamento ??= this.lote().finally(() => {
      this.processamento = undefined;
    });
    return this.processamento;
  }

  private async lote() {
    if (!this.pool) throw new Error('Conexão técnica ausente.');
    const client = await this.pool.connect();
    let descartar = false;
    try {
      const permissao = await client.query(`SELECT 1 FROM pg_catalog.pg_roles
        WHERE rolname=session_user AND rolcanlogin AND NOT rolinherit AND NOT rolsuper
          AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb
          AND pg_has_role(session_user,'korus_vendas_expiracao','MEMBER')
          AND NOT pg_has_role(session_user,'korus_runtime','MEMBER')
          AND NOT pg_has_role(session_user,'korus_migrator','MEMBER')`);
      if (permissao.rowCount !== 1)
        throw new StartupConfigurationError(
          'Papel técnico de expiração inválido.',
        );
      for (let count = 0; count < 32; count++) {
        await client.query('BEGIN');
        await client.query('SET LOCAL ROLE korus_vendas_expiracao');
        await client.query("SET LOCAL lock_timeout='3s'");
        const { rows } = await client.query<{ processada: boolean }>(
          'SELECT public.korus_expirar_proxima_venda() AS processada',
        );
        await client.query('COMMIT');
        if (!rows[0].processada) return count;
      }
      return 32;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        descartar = true;
      }
      throw error;
    } finally {
      client.release(descartar);
    }
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.processamento?.catch(() => undefined);
    await this.pool?.end();
  }
}
