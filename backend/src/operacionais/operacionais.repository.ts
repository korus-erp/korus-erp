import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';

export type CadastroOperacional = { nome: string; email: string };
export const estadosOperacional = [
  'PENDENTE_ATIVACAO',
  'ATIVA',
  'BLOQUEADA',
  'DESATIVADA',
] as const;
export type FiltrosOperacionais = {
  busca?: string;
  estado?: (typeof estadosOperacional)[number];
};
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
export type HistoricoBloqueios = {
  empresaId: string;
  filialId: string;
  usuarioId: string;
  pagina: number;
  limite: number;
  total: number;
  itens: {
    id: string;
    acao: 'BLOQUEAR_CONTA' | 'DESBLOQUEAR_CONTA';
    motivo: string | null;
    responsavel: string;
    ocorridoEm: string;
  }[];
};

export abstract class OperacionaisRepository {
  abstract historico(
    context: TenantAuthorizationContext,
    id: string,
    pagina: number,
    limite: number,
  ): Promise<HistoricoBloqueios>;
  abstract alterarEstado(
    context: TenantAuthorizationContext,
    id: string,
    estado: 'ATIVA' | 'BLOQUEADA',
    justificativa: string,
  ): Promise<Operacional>;
  abstract listar(
    context: TenantAuthorizationContext,
    pagina: number,
    limite: number,
    filtros?: FiltrosOperacionais,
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
