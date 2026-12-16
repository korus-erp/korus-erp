import { describe, expect, it, vi } from 'vitest';
import { AuditRepository } from '../audit/audit.repository.js';
import type { FilialAuthorizationContext } from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { CaixaRepository, type CaixaTransaction } from './caixa.repository.js';
import { CaixaService } from './caixa.service.js';

const EMPRESA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const FILIAL = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CAIXA = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const CHAVE = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

class AuditStub extends AuditRepository {
  constructor(readonly append: () => Promise<void>) {
    super();
  }
}

class CaixaRepositoryStub extends CaixaRepository {
  constructor(private readonly tx: CaixaTransaction) {
    super();
  }

  transaction<T>(
    _context: FilialAuthorizationContext,
    operation: (tx: CaixaTransaction) => Promise<T>,
  ) {
    return operation(this.tx);
  }
}

function contexto(
  perfil: 'ADMINISTRADOR' | 'OPERACIONAL' = 'ADMINISTRADOR',
): FilialAuthorizationContext {
  return {
    scope: 'FILIAL',
    access: 'READ_WRITE',
    usuarioId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    perfil,
    empresaId: EMPRESA as FilialAuthorizationContext['empresaId'],
    filialId: FILIAL as FilialAuthorizationContext['filialId'],
    state: { usuario: 'ATIVA', empresa: 'ATIVA', filial: 'ATIVA' },
  };
}

function transacao() {
  const mocks = {
    appendAudit: vi.fn(async () => undefined),
    bloquearChaveIdempotencia: vi.fn(async () => undefined),
    criarChave: vi.fn(async () => undefined),
    gravarResultado: vi.fn(async () => undefined),
    bloquearCaixaAberto: vi.fn(async () => undefined),
    criarFechamento: vi.fn(
      async (dados: Parameters<CaixaTransaction['criarFechamento']>[0]) => ({
        id: dados.id,
        empresaId: EMPRESA,
        filialId: FILIAL,
        caixaId: dados.caixaId,
        fechadoPor: contexto().usuarioId,
        fechadoEm: new Date('2026-11-11T12:00:00.000Z'),
        contagens: dados.contagensCalculadas,
      }),
    ),
  };
  const auditoria = new AuditStub(mocks.appendAudit);
  const tx: CaixaTransaction = {
    auditoria,
    bloquearChaveIdempotencia: mocks.bloquearChaveIdempotencia,
    buscarComando: vi.fn(async () => null),
    criarChave: mocks.criarChave,
    gravarResultado: mocks.gravarResultado,
    criarCaixa: vi.fn(async () => {
      throw new Error('Não esperado neste teste.');
    }),
    criarMovimento: vi.fn(async () => {
      throw new Error('Não esperado neste teste.');
    }),
    saldoDinheiro: vi.fn(async () => '0.00'),
    calcularTotaisEsperados: vi.fn(async () => ({
      DINHEIRO: '10.00',
      PIX: '0.00',
      CARTAO_DEBITO: '0.00',
      CARTAO_CREDITO: '0.00',
    })),
    bloquearCaixaAberto: mocks.bloquearCaixaAberto,
    listarAbertos: vi.fn(async () => []),
    listarPagina: vi.fn(async () => ({ itens: [], total: 0 })),
    consultar: vi.fn(async () => {
      throw new Error('Não esperado neste teste.');
    }),
    nomesResponsaveis: vi.fn(async () => new Map<string, string>()),
    criarFechamento: mocks.criarFechamento,
  };
  return { tx, auditoria, mocks };
}

describe('CaixaService', () => {
  it('preserva a resposta da consulta operacional e restringe o histórico ao administrador', async () => {
    const { tx } = transacao();
    const service = new CaixaService(new CaixaRepositoryStub(tx));
    await expect(service.listar(contexto('OPERACIONAL'), { estado: 'ABERTO' })).resolves.toEqual([]);
    expect(() => service.listar(contexto('OPERACIONAL'), { estado: 'FECHADO', pagina: '1' }))
      .toThrow('A operação exige perfil de Administrador.');
    await expect(service.listar(contexto(), { estado: 'FECHADO', pagina: '2', limite: '10' }))
      .resolves.toEqual({ itens: [], total: 0, pagina: 2, limite: 10 });
    expect(tx.listarPagina).toHaveBeenCalledExactlyOnceWith({ estado: 'FECHADO', pagina: 2, limite: 10 });
  });
  it('cria chave, fechamento, auditoria e resultado na mesma operação', async () => {
    const { tx, mocks } = transacao();
    const service = new CaixaService(new CaixaRepositoryStub(tx));
    const result = await service.fechar(contexto(), CAIXA, {
      chaveIdempotencia: CHAVE,
      contagens: {
        DINHEIRO: '10.00',
        PIX: '2.00',
        CARTAO_DEBITO: '0.00',
        CARTAO_CREDITO: '0.00',
      },
    });

    expect(mocks.criarChave).toHaveBeenCalledWith(
      expect.objectContaining({
        chaveIdempotencia: CHAVE,
        filialId: FILIAL,
        caixaId: CAIXA,
        tipo: 'FECHAR',
      }),
    );
    expect(mocks.bloquearCaixaAberto).toHaveBeenCalledWith(CAIXA);
    expect(mocks.criarFechamento).toHaveBeenCalledOnce();
    expect(mocks.appendAudit).toHaveBeenCalledOnce();
    expect(mocks.gravarResultado).toHaveBeenCalledOnce();
    expect(result).toMatchObject({
      repetido: false,
      fechamento: {
        contagens: {
          DINHEIRO: {
            esperado: '10.00',
            contado: '10.00',
            diferenca: '0.00',
          },
          PIX: {
            esperado: '0.00',
            contado: '2.00',
            diferenca: '2.00',
          },
        },
      },
    });
  });

  it('nega fechamento por perfil operacional antes de iniciar transação', () => {
    const { tx, mocks } = transacao();
    const service = new CaixaService(new CaixaRepositoryStub(tx));
    expect(() =>
      service.fechar(contexto('OPERACIONAL'), CAIXA, {
        chaveIdempotencia: CHAVE,
        contagens: {
          DINHEIRO: '0.00',
          PIX: '0.00',
          CARTAO_DEBITO: '0.00',
          CARTAO_CREDITO: '0.00',
        },
      }),
    ).toThrow(ApplicationError);
    expect(mocks.bloquearChaveIdempotencia).not.toHaveBeenCalled();
  });
});
