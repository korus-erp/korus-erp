import type { GlobalAuthorizationContext } from '../authorization/authorization-context.js';

export type StoredSmtp = { dadosCifrados: string; versao: number };
export abstract class SmtpConfigurationRepository {
  abstract read(context?: GlobalAuthorizationContext): Promise<StoredSmtp | null>;
  abstract save(context: GlobalAuthorizationContext, dadosCifrados: string, versao: number): Promise<number>;
}
