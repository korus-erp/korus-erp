import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';

export type CadastroOperacional = { nome: string; email: string };
export type Operacional = CadastroOperacional & {
  id: string;
  empresaId: string;
  filialId: string;
  estado: string;
  habilitada: boolean;
};
export type PaginaOperacionais = {
  itens: Operacional[];
  total: number;
  pagina: number;
  limite: number;
};

export abstract class OperacionaisRepository {
  abstract listar(
    context: TenantAuthorizationContext,
    pagina: number,
    limite: number,
  ): Promise<PaginaOperacionais>;
  abstract consultar(
    context: TenantAuthorizationContext,
    id: string,
  ): Promise<Operacional>;
  abstract criar(
    context: TenantAuthorizationContext,
    cadastro: CadastroOperacional,
  ): Promise<Operacional>;
  abstract editar(
    context: TenantAuthorizationContext,
    id: string,
    cadastro: CadastroOperacional,
  ): Promise<Operacional>;
  abstract transferir(
    context: TenantAuthorizationContext,
    id: string,
    filialDestinoId: string,
  ): Promise<Operacional>;
  abstract solicitarConvite(
    context: TenantAuthorizationContext,
    id: string,
  ): Promise<void>;
}
