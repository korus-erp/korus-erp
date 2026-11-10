import {
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ApplicationError } from '../common/errors/application-error.js';
import { RecuperacaoRepository } from './recuperacao.repository.js';
import {
  criarHashDeSenha,
  senhaAtendePolitica,
} from '../identidades/domain/senha.js';

@Injectable()
export class RecuperacaoService {
  private readonly logger = new Logger(RecuperacaoService.name);
  constructor(private readonly repository: RecuperacaoRepository) {}

  async redefinir(input: unknown, ip: string) {
    await this.limitar('redefinir', ip);
    if (
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      Object.keys(input).some((key) => !['token', 'senha'].includes(key)) ||
      !('token' in input) ||
      !('senha' in input) ||
      typeof input.token !== 'string' ||
      !/^[A-Za-z0-9_-]{43}$/.test(input.token) ||
      !senhaAtendePolitica(input.senha)
    )
      throw new ApplicationError('VALIDATION', 'Link ou senha inválidos.');
    const tokenHash = createHash('sha256').update(input.token).digest('hex');
    const senhaHash = await criarHashDeSenha(input.senha);
    if (
      !(await this.persistir(() =>
        this.repository.redefinir(tokenHash, senhaHash),
      ))
    )
      throw new ApplicationError(
        'VALIDATION',
        'Link inválido, expirado ou já utilizado.',
      );
    return { estado: 'REDEFINIDA' as const };
  }

  async solicitar(input: unknown, ip: string) {
    await this.limitar('solicitar', ip);
    if (
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      Object.keys(input).some((key) => key !== 'email') ||
      !('email' in input) ||
      typeof input.email !== 'string' ||
      input.email.trim().length > 254 ||
      !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(input.email.trim())
    ) {
      throw new ApplicationError('VALIDATION', 'Informe um e-mail válido.');
    }
    const email = input.email.trim();
    try {
      await this.repository.solicitar(email);
    } catch {
      // A failure after identifying an account must not become an existence
      // oracle. The transaction rolls back; a receipt never promises delivery.
      this.logger.warn(
        'Solicitação de recuperação não persistida; recibo público neutro.',
      );
    }
    // A receipt is not confirmation of an account, queued email or SMTP delivery.
    return { estado: 'RECEBIDO' as const };
  }
  private async limitar(operacao: string, ip: string) {
    const chave = createHash('sha256')
      .update(`recuperacao:${operacao}:${ip}`)
      .digest('hex');
    if (!(await this.persistir(() => this.repository.limitar(chave))))
      throw new HttpException('Limite de tentativas excedido.', 429);
  }
  private async persistir<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch {
      throw new ServiceUnavailableException(
        'Recuperação indisponível. Tente novamente.',
      );
    }
  }
}
