import {
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { LoginRateLimitService } from './login-rate-limit.service.js';
import { LoginTelemetry } from './login-telemetry.js';
import { LoginUnavailableException } from '../common/errors/login-error.js';
import { verificarSenha } from '../identidades/domain/senha.js';
import { InvalidAuthorizationContextError } from '../database/transaction-executors.js';
import {
  AuthRepository,
  type SessaoValidada,
} from './auth.repository.js';

// Same scrypt work for an unknown identity; this is not an account credential.
const HASH_AUSENTE = `scrypt$${'0'.repeat(32)}$${'0'.repeat(128)}`;
export const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

@Injectable()
export class AuthService {
  constructor(
    private readonly repository: AuthRepository,
    private readonly rateLimit: LoginRateLimitService,
    private readonly telemetry: LoginTelemetry,
  ) {}

  async consultarSessao(identity: SessaoValidada) {
    const { usuarioId, perfil, empresaId, filialId, nome, capacidades } = identity;
    const publica = { usuarioId, perfil, empresaId, filialId, ...(nome ? { nome } : {}), capacidades };
    if (perfil === 'SUPER_ADMIN') return publica;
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
    return { ...publica, ...apresentacao };
  }

  async login(email: string, senha: string, ip: string | null) {
    email = email.trim();
    const recibo = await this.rateLimit.admit(email, ip);
    try {
      return await this.autenticar(email, senha, recibo);
    } catch (error) {
      if (error instanceof UnauthorizedException)
        this.telemetry.record('failure');
      if (error instanceof ServiceUnavailableException)
        throw new LoginUnavailableException();
      throw error;
    }
  }

  private async autenticar(
    email: string,
    senha: string,
    recibo: string | null,
  ) {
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
        recibo,
      ),
    );
    if (!identidade)
      throw new UnauthorizedException('E-mail ou senha inválidos.');
    this.telemetry.record('success');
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
