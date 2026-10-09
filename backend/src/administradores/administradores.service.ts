import { Injectable, HttpException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { GlobalAuthorizationContext } from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { isValidUuid } from '../database/transaction-executors.js';
import { criarHashDeSenha } from '../identidades/domain/senha.js';
import { AdministradoresRepository } from './administradores.repository.js';
import { validarCadastroAdministrador } from './cadastro-administrador.js';

@Injectable()
export class AdministradoresService {
  constructor(private readonly repository: AdministradoresRepository) {}
  private autorizar(context: GlobalAuthorizationContext, id: string) {
    if (
      context?.scope !== 'GLOBAL' ||
      context.perfil !== 'SUPER_ADMIN' ||
      context.state?.usuario !== 'ATIVA' ||
      !isValidUuid(context.usuarioId)
    ) {
      throw new ApplicationError(
        'AUTHORIZATION',
        'Acesso administrativo necessário.',
      );
    }
    if (!isValidUuid(id))
      throw new ApplicationError('VALIDATION', 'Identificador inválido.');
  }
  criar(
    context: GlobalAuthorizationContext,
    empresaId: string,
    input: unknown,
  ) {
    this.autorizar(context, empresaId);
    return this.repository.criar(
      context,
      empresaId,
      validarCadastroAdministrador(input),
    );
  }
  async solicitar(context: GlobalAuthorizationContext, usuarioId: string) {
    this.autorizar(context, usuarioId);
    await this.repository.solicitar(context, usuarioId);
    return { estado: 'SOLICITADO' as const };
  }
  private async limitarTentativa(ip: string, operacao = '') {
    const ipHash = createHash('sha256')
      .update(`${operacao}${ip}`)
      .digest('hex');
    if (!(await this.repository.reservarTentativa(ipHash)))
      throw new HttpException('Limite de tentativas excedido.', 429);
  }
  async validarConvite(input: unknown, ip: string) {
    // Read checks have their own five/minute budget, leaving activation attempts intact.
    await this.limitarTentativa(ip, 'validacao-convite:');
    if (
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      Object.keys(input).some((key) => key !== 'token')
    ) {
      throw new ApplicationError(
        'VALIDATION',
        'Convite inválido ou indisponível.',
      );
    }
    const { token } = input as Record<string, unknown>;
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token))
      throw new ApplicationError(
        'VALIDATION',
        'Convite inválido ou indisponível.',
      );
    const tokenHash = createHash('sha256').update(token).digest('hex');
    if (!(await this.repository.validarConvite(tokenHash)))
      throw new ApplicationError(
        'VALIDATION',
        'Convite inválido ou indisponível.',
      );
    return { estado: 'VALIDO' as const };
  }
  async ativar(input: unknown, ip: string) {
    await this.limitarTentativa(ip);
    if (
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      Object.keys(input).some((key) => !['token', 'senha'].includes(key))
    ) {
      throw new ApplicationError('VALIDATION', 'Ativação inválida.');
    }
    const { token, senha } = input as Record<string, unknown>;
    if (
      typeof token !== 'string' ||
      !/^[A-Za-z0-9_-]{43}$/.test(token) ||
      typeof senha !== 'string' ||
      senha.length < 8 ||
      senha.length > 36 ||
      !/\p{L}/u.test(senha) ||
      !/[0-9]/.test(senha)
    ) {
      throw new ApplicationError('VALIDATION', 'Token ou senha inválidos.');
    }
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const senhaHash = await criarHashDeSenha(senha);
    if (!(await this.repository.ativar(tokenHash, senhaHash)))
      throw new ApplicationError(
        'VALIDATION',
        'Convite inválido ou indisponível.',
      );
    return { estado: 'ATIVA' as const };
  }
}
