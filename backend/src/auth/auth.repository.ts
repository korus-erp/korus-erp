import { sessaoInterna, type TrustedEmpresaId } from '../database/transaction-executors.js';
import type { CodigoModulo } from '../empresas/domain/modulos-empresa.js';

export type IdentidadeAutenticada = {
  usuarioId: string;
  nome?: string;
  perfil: 'SUPER_ADMIN' | 'ADMINISTRADOR' | 'OPERACIONAL';
  empresaId: TrustedEmpresaId | null;
  filialId: string | null;
};

export type SessaoValidada = IdentidadeAutenticada & {
  readonly [sessaoInterna]: string;
  readonly capacidades: readonly CodigoModulo[];
};

export type CredencialLogin = {
  usuarioId: string;
  senhaHash: string;
  algoritmo: string;
  versao: string;
};

export type CredencialVerificada = Pick<
  CredencialLogin,
  'usuarioId' | 'versao'
>;

export type ApresentacaoEmpresa = {
  empresaNomeFantasia: string;
  filiaisAtivas: Array<{ id: string; nome: string }>;
};

export abstract class AuthRepository {
  abstract apresentacaoEmpresa(
    identidade: IdentidadeAutenticada,
  ): Promise<ApresentacaoEmpresa | null>;
  abstract credencial(email: string): Promise<CredencialLogin | null>;
  abstract criarSessao(
    credencial: CredencialVerificada,
    tokenHash: string,
    recibo: string | null,
  ): Promise<IdentidadeAutenticada | null>;
  abstract validarSessao(
    tokenHash: string,
    logout: boolean,
  ): Promise<SessaoValidada | null>;
}
