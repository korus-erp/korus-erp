import type {
  TrustedEmpresaId,
  TrustedFilialId,
} from '../database/transaction-executors.js';
import type { TenantAuthorizationContext } from './authorization-context.js';

export type PersistenceAuthorizationContext = {
  empresaId: string | null;
  filialId: string | null;
  access: string | null;
  visibleFilialIds: string[];
  visibleUsuarioIds: string[];
};

export abstract class AuthorizationRepository {
  abstract filialAtiva(
    empresaId: TrustedEmpresaId,
    filialId: string,
  ): Promise<boolean>;
  abstract filiaisAtivas(
    empresaId: TrustedEmpresaId,
  ): Promise<readonly TrustedFilialId[]>;
  abstract persistenceContext(
    context: TenantAuthorizationContext,
  ): Promise<PersistenceAuthorizationContext>;
}
