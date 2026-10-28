import type { GlobalAuthorizationContext } from '../authorization/authorization-context.js';

export type StoredSmtp = { dadosCifrados: string; versao: number };
export type SmtpTestReservation = StoredSmtp & { tentativaId: string };
export abstract class SmtpConfigurationRepository {
  abstract read(context?: GlobalAuthorizationContext): Promise<StoredSmtp | null>;
  abstract save(context: GlobalAuthorizationContext, dadosCifrados: string, versao: number): Promise<number>;
  abstract reserveTest(context: GlobalAuthorizationContext, versao: number): Promise<SmtpTestReservation>;
  abstract finishTest(context: GlobalAuthorizationContext, tentativaId: string, aceito: boolean): Promise<void>;
}
