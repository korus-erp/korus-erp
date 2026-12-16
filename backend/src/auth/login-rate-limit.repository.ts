export type LoginAdmission = { receipt: string | null; retryAfter: number };
export type LoginMetric = {
  event: string;
  count: number;
  totalMs: number;
  maxMs: number;
};

export type LoginPurgeResult = {
  counters: number;
  receipts: number;
  telemetry: number;
  bytes: number;
  estimatedRows: number;
  remaining: boolean;
  contended: boolean;
};

export abstract class LoginRateLimitRepository {
  abstract admit(
    keys: string[],
    limits: number[],
    windows: number[],
  ): Promise<LoginAdmission>;
  abstract purge(): Promise<LoginPurgeResult>;
  abstract metrics(values: LoginMetric[]): Promise<void>;
}
