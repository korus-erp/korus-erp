import type {
  TrustedEmpresaId,
  TrustedFilialId,
} from '../database/transaction-executors.js';

export abstract class AuthorizationRepository {
  abstract filialAtiva(
    empresaId: TrustedEmpresaId,
    filialId: string,
  ): Promise<boolean>;
  abstract filiaisAtivas(
    empresaId: TrustedEmpresaId,
  ): Promise<readonly TrustedFilialId[]>;
}
