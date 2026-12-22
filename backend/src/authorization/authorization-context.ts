import { ForbiddenException } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import type { IdentidadeAutenticada } from '../auth/auth.repository.js';
import type {
  TrustedEmpresaId,
  TrustedFilialId,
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

export type FilialAuthorizationContext = {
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

export type ConsolidatedAuthorizationContext = {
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
  identidade: IdentidadeAutenticada;
  authorizationContext: AuthorizationContext;
};


export type TenantReadAuthorizationContext =
  | FilialAuthorizationContext
  | Omit<ConsolidatedAuthorizationContext, 'activeFilialIds'>;

export function contextoDeLeituraDaSessao(identidade: IdentidadeAutenticada): TenantReadAuthorizationContext {
  const { usuarioId, perfil, empresaId, filialId } = identidade;
  if (!empresaId || perfil === 'SUPER_ADMIN' || (perfil === 'OPERACIONAL' && !filialId)) {
    throw new ForbiddenException('Contexto de empresa não autorizado.');
  }
  const empresa = empresaId as TrustedEmpresaId;
  if (perfil === 'OPERACIONAL') {
    return {
      scope: 'FILIAL', access: 'READ_WRITE', usuarioId, perfil, empresaId: empresa,
      filialId: filialId as TrustedFilialId,
      state: { usuario: 'ATIVA', empresa: 'ATIVA', filial: 'ATIVA' },
    };
  }
  return {
    scope: 'CONSOLIDATED', access: 'READ_ONLY', usuarioId, perfil, empresaId: empresa, filialId: null,
    state: { usuario: 'ATIVA', empresa: 'ATIVA', filial: 'SOMENTE_ATIVAS' },
  };
}
