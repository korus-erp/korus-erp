import { criarHashDeSenha } from '../identidades/domain/senha.js';
import { BootstrapSuperAdminValidationError } from './bootstrap-super-admin.errors.js';
import {
  BootstrapSuperAdminRepository,
  type BootstrapSuperAdminResult,
} from './bootstrap-super-admin.repository.js';

export type BootstrapSuperAdminInput = {
  nome: string;
  email: string;
  senha: string;
};

export class BootstrapSuperAdminService {
  constructor(private readonly repository: BootstrapSuperAdminRepository) {}

  hasSuperAdmin(): Promise<boolean> {
    return this.repository.hasSuperAdmin();
  }

  async execute(
    input: BootstrapSuperAdminInput,
  ): Promise<BootstrapSuperAdminResult> {
    const nome = input.nome.trim();
    const email = input.email.trim();
    if (!nome || !email || !input.senha) {
      throw new BootstrapSuperAdminValidationError();
    }

    const senhaHash = await criarHashDeSenha(input.senha);
    return this.repository.provision({ nome, email, senhaHash });
  }
}
