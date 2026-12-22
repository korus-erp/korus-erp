import type { FastifyRequest } from 'fastify';
import type { SessaoValidada } from '../auth/auth.repository.js';
import type {
  TrustedEmpresaId,
  TrustedFilialId,
  VinculoDeSessao,
} from '../database/transaction-executors.js';

export type GlobalAuthorizationContext = {
  scope: 'GLOBAL';
  usuarioId: string;
  perfil: 'SUPER_ADMIN';
  state: {
    usuario: 'ATIVA';
    empresa: null;
    filial: null;
  };
};

export type FilialAuthorizationContext = VinculoDeSessao & {
  scope: 'FILIAL';
  access: 'READ_WRITE';
  usuarioId: string;
  perfil: 'ADMINISTRADOR' | 'OPERACIONAL';
  empresaId: TrustedEmpresaId;
  filialId: TrustedFilialId;
  state: {
    usuario: 'ATIVA';
    empresa: 'ATIVA';
    filial: 'ATIVA';
  };
};

export type ConsolidatedAuthorizationContext = VinculoDeSessao & {
  scope: 'CONSOLIDATED';
  access: 'READ_ONLY';
  usuarioId: string;
  perfil: 'ADMINISTRADOR';
  empresaId: TrustedEmpresaId;
  filialId: null;
  activeFilialIds: readonly TrustedFilialId[];
  state: {
    usuario: 'ATIVA';
    empresa: 'ATIVA';
    filial: 'SOMENTE_ATIVAS';
  };
};

export type TenantAuthorizationContext =
  FilialAuthorizationContext | ConsolidatedAuthorizationContext;

export type AuthorizationContext =
  GlobalAuthorizationContext | TenantAuthorizationContext;

export type AuthorizationRequest = FastifyRequest & {
  identidade: SessaoValidada;
  authorizationContext: AuthorizationContext;
};
