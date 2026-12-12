import {
  Injectable,
  Logger,
  type OnModuleInit,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  LoginRateLimitRepository,
  type LoginMetric,
} from './login-rate-limit.repository.js';

type Event =
  | 'admitted'
  | 'success'
  | 'failure'
  | 'limited'
  | 'unavailable'
  | 'origin_failure'
  | 'latency'
  | 'purge_failure';

@Injectable()
export class LoginTelemetry implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LoginTelemetry.name);
  private readonly pending = new Map<Event, LoginMetric>();
  private flushTimer?: ReturnType<typeof setInterval>;
  private purgeTimer?: ReturnType<typeof setInterval>;
  private flushing?: Promise<void>;
  private purging?: Promise<void>;
  constructor(private readonly repository: LoginRateLimitRepository) {}
  record(event: Event, ms = 0) {
    const current = this.pending.get(event) ?? {
      event,
      count: 0,
      totalMs: 0,
      maxMs: 0,
    };
    current.count++;
    current.totalMs += ms;
    current.maxMs = Math.max(current.maxMs, ms);
    this.pending.set(event, current);
  }
  onModuleInit() {
    this.flushTimer = setInterval(() => {
      void this.flush();
    }, 60_000);
    this.purgeTimer = setInterval(() => {
      void this.purge();
    }, 3_600_000);
    this.flushTimer.unref();
    this.purgeTimer.unref();
    void this.purge();
  }
  async onModuleDestroy() {
    clearInterval(this.flushTimer);
    clearInterval(this.purgeTimer);
    await this.purging;
    await this.flushing;
    await this.flush();
  }
  flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    const snapshot = [...this.pending.values()];
    if (!snapshot.length) return Promise.resolve();
    this.pending.clear();
    this.flushing = Promise.resolve()
      .then(() => this.repository.metrics(snapshot))
      .catch(() => {
        // Bounded cardinality; retain aggregate counts for recovery. No identifiers.
        for (const value of snapshot) {
          const old = this.pending.get(value.event as Event);
          this.pending.set(value.event as Event, {
            ...value,
            count: value.count + (old?.count ?? 0),
            totalMs: value.totalMs + (old?.totalMs ?? 0),
            maxMs: Math.max(value.maxMs, old?.maxMs ?? 0),
          });
        }
        this.logger.warn({ event: 'login_telemetry_unavailable' });
      })
      .finally(() => {
        this.flushing = undefined;
      });
    return this.flushing;
  }
  purge(): Promise<void> {
    if (this.purging) return this.purging;
    this.purging = (async () => {
      for (let batch = 0; batch < 20; batch++) {
        const result = await this.repository.purge();
        this.logger.log({ event: 'login_rate_limit_storage', ...result });
        if (!result.remaining) {
          this.logger.log({
            event: 'login_rate_limit_purge_cycle',
            outcome: 'completed',
            batches: batch + 1,
          });
          return;
        }
        if (result.counters + result.receipts + result.telemetry === 0) {
          // Work still exists, but another transaction owns it. Defer rather
          // than spin over the same locked candidates in twenty transactions.
          this.logger.log({
            event: 'login_rate_limit_purge_cycle',
            outcome: 'deferred',
            contended: result.contended,
            batches: batch + 1,
          });
          return;
        }
      }
      this.logger.log({
        event: 'login_rate_limit_purge_cycle',
        outcome: 'budget_exhausted',
        batches: 20,
      });
    })()
      .catch(() => {
        this.record('purge_failure');
        this.logger.warn({ event: 'login_rate_limit_purge_failed' });
      })
      .finally(() => {
        this.purging = undefined;
      });
    return this.purging;
  }
}
