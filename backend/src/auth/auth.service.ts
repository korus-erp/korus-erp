import {
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { verificarSenha } from '../identidades/domain/senha.js';
import { InvalidAuthorizationContextError } from '../database/transaction-executors.js';
import {
  AuthRepository,
  type IdentidadeAutenticada,
} from './auth.repository.js';

// Same scrypt work for an unknown identity; this is not an account credential.
const HASH_AUSENTE = `scrypt$${'0'.repeat(32)}$${'0'.repeat(128)}`;
export const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

@Injectable()
export class AuthService {
  constructor(private readonly repository: AuthRepository) {}

  async consultarSessao(identity: IdentidadeAutenticada) {
    if (identity.perfil === 'SUPER_ADMIN') return identity;
    const apresentacao = await this.persistir(async () => {
      try {
        return await this.repository.apresentacaoEmpresa(identity);
      } catch (error) {
        if (error instanceof InvalidAuthorizationContextError) return null;
        throw error;
      }
    });
    if (!apresentacao)
      throw new UnauthorizedException('Sessão inválida ou expirada.');
    return { ...identity, ...apresentacao };
  }

  async login(email: string, senha: string) {
    const credencial = await this.persistir(() =>
      this.repository.credencial(email),
    );
    const valida = await verificarSenha(
      senha,
      credencial?.senhaHash ?? HASH_AUSENTE,
    ).catch(() => false);
    if (!valida || !credencial || credencial.algoritmo !== 'scrypt') {
      throw new UnauthorizedException('E-mail ou senha inválidos.');
    }
    const token = randomBytes(32).toString('base64url');
    const identidade = await this.persistir(() =>
      this.repository.criarSessao(
        { usuarioId: credencial.usuarioId, versao: credencial.versao },
        hashToken(token),
      ),
    );
    if (!identidade)
      throw new UnauthorizedException('E-mail ou senha inválidos.');
    return { token, identidade };
  }

  async validar(token: string | undefined, logout = false) {
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
      throw new UnauthorizedException('Sessão inválida ou expirada.');
    }
    const identidade = await this.persistir(() =>
      this.repository.validarSessao(hashToken(token), logout),
    );
    if (!identidade)
      throw new UnauthorizedException('Sessão inválida ou expirada.');
    return identidade;
  }

  private async persistir<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch {
      throw new ServiceUnavailableException(
        'Autenticação indisponível. Tente novamente.',
      );
    }
  }
}
