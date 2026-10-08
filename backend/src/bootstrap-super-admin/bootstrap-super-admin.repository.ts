export type BootstrapSuperAdminPersistenceInput = {
  nome: string;
  email: string;
  senhaHash: string;
};

export type BootstrapSuperAdminResult =
  { status: 'created' } | { status: 'already-exists' };

export abstract class BootstrapSuperAdminRepository {
  abstract hasSuperAdmin(): Promise<boolean>;
  abstract provision(
    input: BootstrapSuperAdminPersistenceInput,
  ): Promise<BootstrapSuperAdminResult>;
}
