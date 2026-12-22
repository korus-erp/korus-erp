import { cadastroPersistidoParaTeste } from './empresa-cadastro.fixture.js';
import { PrismaPg } from '@prisma/adapter-pg';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PrismaClient, type Prisma } from '../src/generated/prisma/client.js';
import { PrismaService } from '../src/database/prisma.service.js';
import {
  PrismaGlobalTransactionExecutor,
  PrismaInternalTenantTransactionExecutor,
  prismaTransactionOperation,
} from '../src/database/prisma-transaction-executors.js';
import type {
  InternalTenantTransactionExecutor,
  TrustedEmpresaId,
} from '../src/database/transaction-executors.js';

const runtimeUrl = process.env.TEST_DATABASE_URL;
const migrationUrl = process.env.TEST_MIGRATION_DATABASE_URL;

type ContextSnapshot = {
  empresaId: string | null;
  backendPid: number;
};

abstract class ContextoTenantProbeRepository {
  abstract consultar(empresaId: TrustedEmpresaId): Promise<ContextSnapshot>;
}

function trustedEmpresaId(value: string): TrustedEmpresaId {
  return value as TrustedEmpresaId;
}

async function readContextSnapshot(
  transaction: Prisma.TransactionClient,
): Promise<ContextSnapshot> {
  const [snapshot] = await transaction.$queryRaw<
    Array<{ empresa_id: string | null; backend_pid: number }>
  >`
    SELECT
      NULLIF(current_setting('app.current_empresa_id', true), '') AS empresa_id,
      pg_backend_pid() AS backend_pid
  `;
  if (!snapshot) {
    throw new Error('O PostgreSQL não retornou o contexto da transação.');
  }
  return {
    empresaId: snapshot.empresa_id,
    backendPid: snapshot.backend_pid,
  };
}

class PrismaContextoTenantProbeRepository extends ContextoTenantProbeRepository {
  constructor(
    private readonly transactions: InternalTenantTransactionExecutor,
    private readonly synchronize?: () => Promise<void>,
  ) {
    super();
  }

  consultar(empresaId: TrustedEmpresaId): Promise<ContextSnapshot> {
    return this.transactions.execute(
      empresaId,
      prismaTransactionOperation(async (transaction) => {
        const snapshot = await readContextSnapshot(transaction);
        await this.synchronize?.();
        return snapshot;
      }),
    );
  }
}

class ConsultarContextoTenantService {
  constructor(private readonly repository: ContextoTenantProbeRepository) {}

  execute(empresaId: TrustedEmpresaId): Promise<ContextSnapshot> {
    return this.repository.consultar(empresaId);
  }
}

describe('contexto transacional de tenant no PostgreSQL', () => {
  let runtimeDatabase: PrismaService;
  let globalTransactions: PrismaGlobalTransactionExecutor;
  let tenantTransactions: PrismaInternalTenantTransactionExecutor;
  let service: ConsultarContextoTenantService;
  let migrationPool: Pool;
  let migrationClient: PrismaClient;

  beforeAll(async () => {
    if (!runtimeUrl || !migrationUrl) {
      throw new Error('As URLs do banco descartável não foram configuradas.');
    }

    runtimeDatabase = new PrismaService({ url: runtimeUrl, poolMax: 2 });
    await runtimeDatabase.onModuleInit();
    globalTransactions = new PrismaGlobalTransactionExecutor(runtimeDatabase);
    tenantTransactions = new PrismaInternalTenantTransactionExecutor(
      runtimeDatabase,
    );
    service = new ConsultarContextoTenantService(
      new PrismaContextoTenantProbeRepository(tenantTransactions),
    );

    migrationPool = new Pool({ connectionString: migrationUrl });
    migrationClient = new PrismaClient({
      adapter: new PrismaPg(migrationPool),
    });
    await migrationClient.$connect();
  });

  beforeEach(async () => {
    await migrationClient.$executeRaw`
      TRUNCATE TABLE public.inspecoes_venda, public.estornos_venda, public.itens_pos_venda, public.operacoes_pos_venda, public.pagamentos_venda, public.aprovacoes_comerciais_venda, public.politicas_comerciais_venda, public.reservas_venda, public.politicas_reserva, public.custos_itens_venda, public.itens_venda_unidades, public.itens_venda, public.chaves_vendas, public.vendas, public.clientes, public.login_limites, public.login_admissoes, public.login_telemetria, public.ordens_servico_anexos, public.trocas_email, public.ordens_servico_pecas_conferencias, public.ordens_servico_pecas_estornos, public.ordens_servico_pecas_utilizadas, public.caixa_fechamento_contagens, public.caixa_fechamentos, public.ordens_servico_eventos_financeiros, public.caixa_movimentos, public.chaves_caixa, public.caixas, public.importacoes_produtos, "ordens_servico_identificadores", "ordens_servico_checklist_itens", "ordens_servico_custodia_terceiros", "ordens_servico_custodia_eventos", "ordens_servico_proposta_itens", "ordens_servico_propostas", "ordens_servico_recibo_eventos", "ordens_servico_links_decisao", "ordens_servico_decisoes", "chaves_os", "ordens_servico", public.reconciliacoes_estoque,
        "chaves_estoque", "movimentos_locais", "saldos_locais", "locais_estoque", "recuperacoes_senha", "convites_administrador", "convite_limites", "eventos_auditoria",
        "eventos_autenticacao", "sessoes",
        "usuario_filial_historico",
        "usuario_credenciais",
        "usuarios",
        "identificadores_imei",
        "unidades_fisicas",
        "movimentos_estoque",
        "saldos_estoque",
        "produtos",
        "filiais",
        "categorias", public.empresas_modulos, public.empresas_configuracoes_modulares, "empresas"
    `;
  });

  afterAll(async () => {
    await runtimeDatabase.onModuleDestroy();
    await migrationClient.$disconnect();
    await migrationPool.end();
  });

  async function contextoForaDaTransacaoTenant(): Promise<ContextSnapshot> {
    return globalTransactions.execute(
      prismaTransactionOperation(readContextSnapshot),
    );
  }

  it('limita o contexto à transação mesmo reutilizando a mesma conexão', async () => {
    const empresaA = trustedEmpresaId(randomUUID());
    const empresaB = trustedEmpresaId(randomUUID());

    const contextoA = await service.execute(empresaA);
    const semContexto = await contextoForaDaTransacaoTenant();
    const contextoB = await service.execute(empresaB);

    expect(contextoA.empresaId).toBe(empresaA);
    expect(semContexto.empresaId).toBeNull();
    expect(contextoB.empresaId).toBe(empresaB);
    expect(
      new Set([
        contextoA.backendPid,
        semContexto.backendPid,
        contextoB.backendPid,
      ]).size,
    ).toBe(1);
  });

  it('não propaga contexto entre operações concorrentes', async () => {
    const empresaA = trustedEmpresaId(randomUUID());
    const empresaB = trustedEmpresaId(randomUUID());
    let participantes = 0;
    let liberarTransacoes: (() => void) | undefined;
    const transacoesSobrepostas = new Promise<void>((resolve) => {
      liberarTransacoes = resolve;
    });
    const aguardarOutraTransacao = async (): Promise<void> => {
      participantes += 1;
      if (participantes === 2) {
        liberarTransacoes?.();
      }
      await transacoesSobrepostas;
    };
    const concurrentService = new ConsultarContextoTenantService(
      new PrismaContextoTenantProbeRepository(
        tenantTransactions,
        aguardarOutraTransacao,
      ),
    );

    const [contextoA, contextoB] = await Promise.all([
      concurrentService.execute(empresaA),
      concurrentService.execute(empresaB),
    ]);

    expect(contextoA.empresaId).toBe(empresaA);
    expect(contextoB.empresaId).toBe(empresaB);
    expect(contextoA.backendPid).not.toBe(contextoB.backendPid);
  }, 2_000);

  it('reverte as escritas e encerra o contexto quando a operação falha', async () => {
    if (!runtimeUrl)
      throw new Error('URL do banco descartável não configurada.');
    const failure = new Error('falha controlada');
    const rollbackDatabase = new PrismaService({ url: runtimeUrl, poolMax: 1 });
    const rollbackGlobalTransactions = new PrismaGlobalTransactionExecutor(
      rollbackDatabase,
    );
    const rollbackTenantTransactions =
      new PrismaInternalTenantTransactionExecutor(rollbackDatabase);
    await rollbackDatabase.onModuleInit();

    try {
      const empresaId = await migrationClient.$transaction(
        async (transaction) => {
          const empresa = await transaction.empresa.create({
            data: { ...cadastroPersistidoParaTeste(), status: 'ATIVA' },
            select: { id: true },
          });
          await transaction.filial.create({
            data: {
              empresaId: empresa.id,
              nome: 'Filial inicial',
              cnpj: '11222333000181',
              endereco: 'Rua Inicial, 1',
              contato: 'inicial@empresa.test',
              ativa: true,
            },
          });
          return empresa.id;
        },
      );
      let contextoAntesDoRollback: ContextSnapshot | undefined;

      await expect(
        rollbackTenantTransactions.execute(
          trustedEmpresaId(empresaId),
          prismaTransactionOperation(async (transaction) => {
            contextoAntesDoRollback = await readContextSnapshot(transaction);
            await transaction.filial.create({
              data: {
                empresaId,
                nome: 'Filial revertida',
                cnpj: '11222333000262',
                endereco: 'Rua Revertida, 2',
                contato: 'revertida@empresa.test',
                ativa: true,
              },
            });
            throw failure;
          }),
        ),
      ).rejects.toBe(failure);

      await expect(
        migrationClient.filial.count({ where: { empresaId } }),
      ).resolves.toBe(1);

      const contextoDepoisDoRollback = await rollbackGlobalTransactions.execute(
        prismaTransactionOperation(readContextSnapshot),
      );
      expect(contextoAntesDoRollback).toBeDefined();
      expect(contextoDepoisDoRollback).toEqual({
        empresaId: null,
        backendPid: contextoAntesDoRollback?.backendPid,
      });
    } finally {
      await rollbackDatabase.onModuleDestroy();
    }
  });
});
