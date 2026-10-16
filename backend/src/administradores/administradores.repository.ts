import type { GlobalAuthorizationContext } from '../authorization/authorization-context.js';

export type CadastroAdministrador = { nome: string; email: string };
export type AdministradorCriado = {
  id: string;
  empresaId: string;
  estado: 'PENDENTE_ATIVACAO';
};
export type AdministradorAdministrativo = {
  id: string;
  nome: string;
  email: string;
  empresaId: string;
  estado: 'PENDENTE_ATIVACAO' | 'ATIVA' | 'BLOQUEADA' | 'DESATIVADA';
  habilitada: boolean;
  createdAt: Date;
  updatedAt: Date;
};
export type PaginaAdministradores = {
  itens: AdministradorAdministrativo[];
  total: number;
  pagina: number;
  limite: number;
};
export type ConviteAdministrativo = {
  estado: 'SOLICITADO' | 'PROCESSANDO' | 'ENVIADO' | 'CONSUMIDO' | null;
  podeSolicitar: boolean;
};
export type EntregaConvite = {
  usuarioId: string;
  email: string;
  tentativaId: string;
};

export abstract class AdministradoresRepository {
  abstract listar(
    context: GlobalAuthorizationContext,
    empresaId: string,
    pagina: number,
    limite: number,
  ): Promise<PaginaAdministradores>;
  abstract consultar(
    context: GlobalAuthorizationContext,
    empresaId: string,
    usuarioId: string,
  ): Promise<AdministradorAdministrativo>;
  abstract consultarConvite(
    context: GlobalAuthorizationContext,
    empresaId: string,
    usuarioId: string,
  ): Promise<ConviteAdministrativo>;
  abstract criar(
    context: GlobalAuthorizationContext,
    empresaId: string,
    cadastro: CadastroAdministrador,
  ): Promise<AdministradorCriado>;
  abstract solicitar(
    context: GlobalAuthorizationContext,
    usuarioId: string,
  ): Promise<void>;
  abstract reservarTentativa(ipHash: string): Promise<boolean>;
  abstract validarConvite(tokenHash: string): Promise<boolean>;
  abstract ativar(tokenHash: string, senhaHash: string): Promise<boolean>;
  abstract obterEntrega(tokenHash: string): Promise<EntregaConvite | null>;
  abstract concluirEntrega(
    entrega: EntregaConvite,
    enviado: boolean,
  ): Promise<boolean>;
}
