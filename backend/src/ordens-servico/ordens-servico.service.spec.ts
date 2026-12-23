import { describe, expect, it } from 'vitest';
import type {
  FilialAuthorizationContext,
  TenantAuthorizationContext,
} from '../authorization/authorization-context.js';
import type {
  TrustedEmpresaId,
  TrustedFilialId,
} from '../database/transaction-executors.js';
import { ApplicationError } from '../common/errors/application-error.js';
import type { EstoqueService } from '../estoque/estoque.service.js';
import {
  OrdensServicoRepository,
  type ConsultaLink,
  type FiltrosOrdensServico,
  type OrdemServicoDetalhePublico,
  type OrdemServicoTransaction,
  type PaginaOrdensServico,
  type PaginaPecas,
  type ResultadoDecisao,
} from './ordens-servico.repository.js';
import type { PublicacaoService } from '../white-label/publicacao.service.js';
import { OrdensServicoService } from './ordens-servico.service.js';

const uuid = '11111111-1111-4111-8111-111111111111';

class RepositoryStub extends OrdensServicoRepository {
  transactionCalls = 0;

  listar(
    _context: TenantAuthorizationContext,
    _filtros: FiltrosOrdensServico,
  ): Promise<PaginaOrdensServico> {
    return Promise.reject(new Error('Método não usado pelo teste.'));
  }

  consultarPorId(
    _context: TenantAuthorizationContext,
    _osId: string,
  ): Promise<OrdemServicoDetalhePublico | null> {
    return Promise.reject(new Error('Método não usado pelo teste.'));
  }

  transaction<T>(
    _context: TenantAuthorizationContext,
    _operation: (tx: OrdemServicoTransaction) => Promise<T>,
  ): Promise<T> {
    this.transactionCalls += 1;
    return Promise.reject(new Error('Transação não esperada pelo teste.'));
  }

  consultarLink(_tokenHash: string): Promise<ConsultaLink | null> {
    return Promise.reject(new Error('Método não usado pelo teste.'));
  }

  decidirLink(_dados: {
    tokenHash: string;
    numeroVersao: number;
    tipo: 'AUTORIZADA' | 'RECUSADA';
    chaveIdempotencia: string;
  }): Promise<ResultadoDecisao> {
    return Promise.reject(new Error('Método não usado pelo teste.'));
  }

  listarPecas(
    _context: TenantAuthorizationContext,
    _osId: string,
    _pagina: number,
    _limite: number,
    _limiteHistorico?: number,
  ): Promise<PaginaPecas> {
    return Promise.reject(new Error('Método não usado pelo teste.'));
  }
}

function context(
  perfil: FilialAuthorizationContext['perfil'],
): FilialAuthorizationContext {
  return {
    scope: 'FILIAL',
    access: 'READ_WRITE',
    usuarioId: uuid,
    perfil,
    empresaId: uuid as TrustedEmpresaId,
    filialId: uuid as TrustedFilialId,
    state: {
      usuario: 'ATIVA',
      empresa: 'ATIVA',
      filial: 'ATIVA',
    },
  };
}

describe('atribuição técnica da OS', () => {
  it('nega a atribuição por OPERACIONAL antes de abrir uma transação', () => {
    const repository = new RepositoryStub();
    const service = new OrdensServicoService(repository, {} as EstoqueService, {} as PublicacaoService);

    expect(() =>
      service.atribuirTecnico(context('OPERACIONAL'), uuid, {
        usuarioId: uuid,
      }),
    ).toThrow(ApplicationError);
    expect(repository.transactionCalls).toBe(0);
  });

  it('rejeita campos de atribuição não contratados antes da transação', () => {
    const repository = new RepositoryStub();
    const service = new OrdensServicoService(repository, {} as EstoqueService, {} as PublicacaoService);

    expect(() =>
      service.atribuirTecnico(context('ADMINISTRADOR'), uuid, {
        usuarioId: uuid,
        tecnicoId: uuid,
      }),
    ).toThrow(ApplicationError);
    expect(repository.transactionCalls).toBe(0);
  });
});
