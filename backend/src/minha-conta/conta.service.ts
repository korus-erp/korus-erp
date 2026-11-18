import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { hashToken } from '../auth/auth.service.js';
import { AuthRepository } from '../auth/auth.repository.js';
import {
  criarHashDeSenha,
  senhaAtendePolitica,
  verificarSenha,
} from '../identidades/domain/senha.js';
import {
  validarNomeIdentidade,
  validarEmailIdentidade,
} from '../identidades/domain/cadastro-identidade.js';
import { ContaRepository } from './conta.repository.js';

function campos(input: unknown, ...keys: string[]): Record<string, string> {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new BadRequestException();
  const body = input as Record<string, unknown>;
  if (
    Object.keys(body).length !== keys.length ||
    keys.some(
      (key) =>
        !Object.hasOwn(body, key) ||
        typeof body[key] !== 'string' ||
        !body[key],
    )
  )
    throw new BadRequestException();
  return body as Record<string, string>;
}
function verificar(status: number) {
  if (status >= 400) throw new HttpException('Operação não concluída.', status);
}
export type Titular = { sessao: string; id: string; ip: string };

@Injectable()
export class ContaService {
  constructor(
    private readonly contas: ContaRepository,
    private readonly auth: AuthRepository,
  ) {}
  async ler(sessao: string) {
    const dados = await this.contas.ler(sessao);
    if (!dados) throw new UnauthorizedException();
    return dados;
  }
  async nome(sessao: string, input: unknown) {
    const nome = validarNomeIdentidade(campos(input, 'nome').nome);
    verificar(await this.contas.nome(sessao, nome));
    return { nome };
  }
  private async reautenticar(titular: Titular, senha: string) {
    for (const chave of ['ip:' + titular.ip, 'conta:' + titular.id]) {
      if (!(await this.contas.limitar(hashToken('minha-conta:' + chave))))
        throw new HttpException('Limite de tentativas.', 429);
    }
    const { email } = await this.ler(titular.sessao);
    const cred = await this.auth.credencial(email);
    if (
      cred?.usuarioId !== titular.id ||
      cred.algoritmo !== 'scrypt' ||
      !(await verificarSenha(senha, cred.senhaHash))
    )
      throw new ForbiddenException();
    return cred.versao;
  }
  async senha(titular: Titular, input: unknown) {
    const { senhaAtual, novaSenha } = campos(input, 'senhaAtual', 'novaSenha');
    if (!senhaAtendePolitica(novaSenha) || senhaAtual === novaSenha)
      throw new BadRequestException();
    const versao = await this.reautenticar(titular, senhaAtual);
    verificar(
      await this.contas.senha(
        titular.sessao,
        versao,
        await criarHashDeSenha(novaSenha),
      ),
    );
  }
  async solicitar(titular: Titular, input: unknown) {
    const { senhaAtual, novoEmail } = campos(input, 'senhaAtual', 'novoEmail');
    const email = validarEmailIdentidade(novoEmail);
    const versao = await this.reautenticar(titular, senhaAtual);
    verificar(await this.contas.solicitar(titular.sessao, versao, email));
    return { estado: 'SOLICITADO' };
  }
  async confirmar(sessao: string, input: unknown) {
    const { confirmacaoAtual, confirmacaoNova } = campos(
      input,
      'confirmacaoAtual',
      'confirmacaoNova',
    );
    verificar(
      await this.contas.confirmar(
        sessao,
        hashToken(confirmacaoAtual.trim()),
        hashToken(confirmacaoNova.trim()),
      ),
    );
  }
}
