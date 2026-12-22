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
import type { TrustedEmpresaId } from '../src/database/transaction-executors.js';

const runtimeUrl = process.env.TEST_DATABASE_URL;
const migrationUrl = process.env.TEST_MIGRATION_DATABASE_URL;

const protectedTables = [
  'empresas',
  'filiais',
  'usuarios',
  'usuario_credenciais',
  'usuario_filial_historico',
] as const;

function trustedEmpresaId(value: string): TrustedEmpresaId {
  return value as TrustedEmpresaId;
}

describe('isolamento RLS dos dados de tenant', () => {
  let runtimeDatabase: PrismaService;
  let globalTransactions: PrismaGlobalTransactionExecutor;
  let tenantTransactions: PrismaInternalTenantTransactionExecutor;
  let migrationPool: Pool;
  let migrationClient: PrismaClient;

  beforeAll(async () => {
    if (!runtimeUrl || !migrationUrl) {
      throw new Error('As URLs do banco descartável não foram configuradas.');
    }

    runtimeDatabase = new PrismaService({ url: runtimeUrl });
    await runtimeDatabase.onModuleInit();
    globalTransactions = new PrismaGlobalTransactionExecutor(runtimeDatabase);
    tenantTransactions = new PrismaInternalTenantTransactionExecutor(
      runtimeDatabase,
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

  async function criarEmpresaComFilial(sufixo: string) {
    return migrationClient.$transaction(async (transaction) => {
      const empresa = await transaction.empresa.create({
        data: { ...cadastroPersistidoParaTeste() },
      });
      const filial = await transaction.filial.create({
        data: {
          empresaId: empresa.id,
          nome: `Filial ${sufixo}`,
          cnpj: sufixo === 'A' ? '11222333000181' : '11222333000262',
          endereco: `Rua ${sufixo}`,
          contato: `${sufixo.toLowerCase()}@empresa.test`,
        },
      });
      return { empresa, filial };
    });
  }

  async function criarTenantCompleto(sufixo: 'A' | 'B') {
    const tenant = await criarEmpresaComFilial(sufixo);
    const usuario = await migrationClient.usuario.create({
      data: {
        email: `${sufixo.toLowerCase()}@empresa.test`,
        nome: `Usuário ${sufixo}`,
        perfil: 'OPERACIONAL',
        empresaId: tenant.empresa.id,
        filialId: tenant.filial.id,
      },
    });
    const credencial = await migrationClient.usuarioCredencial.create({
      data: { usuarioId: usuario.id, senhaHash: `hash-${sufixo}` },
    });
    const historico = await migrationClient.usuarioFilialHistorico.create({
      data: {
        usuarioId: usuario.id,
        empresaId: tenant.empresa.id,
        filialId: tenant.filial.id,
      },
    });
    return { ...tenant, usuario, credencial, historico };
  }

  async function consultarRegistrosDoTenant(empresaId: string) {
    return tenantTransactions.execute(
      trustedEmpresaId(empresaId),
      prismaTransactionOperation(async (transaction) => ({
        empresas: await transaction.empresa.findMany({ select: { id: true } }),
        filiais: await transaction.filial.findMany({ select: { id: true } }),
        usuarios: await transaction.usuario.findMany({ select: { id: true } }),
        credenciais: await transaction.usuarioCredencial.findMany({
          select: { id: true },
        }),
        historicos: await transaction.usuarioFilialHistorico.findMany({
          select: { id: true },
        }),
      })),
    );
  }

  it('versiona policies FOR ALL com USING e WITH CHECK em todas as tabelas protegidas', async () => {
    const policies = await migrationClient.$queryRaw<
      Array<{
        tablename: string;
        policyname: string;
        cmd: string;
        roles: string[];
        qual: string | null;
        with_check: string | null;
      }>
    >`
      SELECT tablename, policyname, cmd, roles::text[], qual, with_check
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = ANY(${protectedTables})
      ORDER BY tablename, policyname
    `;

    expect(policies).toHaveLength(protectedTables.length * 2);
    for (const table of protectedTables) {
      expect(policies).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            tablename: table,
            policyname: `${table}_migrator_all`,
            cmd: 'ALL',
            roles: ['korus_migrator'],
          }),
          expect.objectContaining({
            tablename: table,
            policyname: `${table}_tenant_isolation`,
            cmd: 'ALL',
            roles: ['korus_runtime'],
          }),
        ]),
      );
    }
    expect(policies.every(({ qual, with_check }) => qual && with_check)).toBe(
      true,
    );
  });

  it('habilita e força RLS sem tornar o runtime proprietário ou capaz de ignorá-lo', async () => {
    const tables = await migrationClient.$queryRaw<
      Array<{
        relname: string;
        relrowsecurity: boolean;
        relforcerowsecurity: boolean;
        runtime_is_owner: boolean;
      }>
    >`
      SELECT
        c.relname,
        c.relrowsecurity,
        c.relforcerowsecurity,
        pg_get_userbyid(c.relowner) = 'korus_runtime' AS runtime_is_owner
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = ANY(${protectedTables})
      ORDER BY c.relname
    `;
    const [role] = await migrationClient.$queryRaw<
      Array<{
        rolsuper: boolean;
        rolcreaterole: boolean;
        rolcreatedb: boolean;
        rolbypassrls: boolean;
        can_create_in_public: boolean;
        is_migrator_member: boolean;
      }>
    >`
      SELECT
        rolsuper,
        rolcreaterole,
        rolcreatedb,
        rolbypassrls,
        has_schema_privilege('korus_runtime', 'public', 'CREATE') AS can_create_in_public,
        pg_has_role('korus_runtime', 'korus_migrator', 'MEMBER') AS is_migrator_member
      FROM pg_roles
      WHERE rolname = 'korus_runtime'
    `;
    const privileges = await migrationClient.$queryRaw<
      Array<{
        relname: string;
        can_select: boolean;
        can_insert: boolean;
        can_update: boolean;
        can_delete: boolean;
        can_truncate: boolean;
        can_trigger: boolean;
      }>
    >`
      SELECT
        c.relname,
        has_table_privilege('korus_runtime', c.oid, 'SELECT') AS can_select,
        has_table_privilege('korus_runtime', c.oid, 'INSERT') AS can_insert,
        has_table_privilege('korus_runtime', c.oid, 'UPDATE') AS can_update,
        has_table_privilege('korus_runtime', c.oid, 'DELETE') AS can_delete,
        has_table_privilege('korus_runtime', c.oid, 'TRUNCATE') AS can_truncate,
        has_table_privilege('korus_runtime', c.oid, 'TRIGGER') AS can_trigger
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = ANY(${protectedTables})
      ORDER BY c.relname
    `;

    expect(tables).toHaveLength(protectedTables.length);
    expect(
      tables.every(
        (table) =>
          table.relrowsecurity &&
          table.relforcerowsecurity &&
          !table.runtime_is_owner,
      ),
    ).toBe(true);
    expect(role).toEqual({
      rolsuper: false,
      rolcreaterole: false,
      rolcreatedb: false,
      rolbypassrls: false,
      can_create_in_public: false,
      is_migrator_member: false,
    });
    expect(privileges).toEqual(
      protectedTables
        .map((relname) => ({
          relname,
          can_select: true,
          can_insert: true,
          can_update: relname === 'usuario_credenciais',
          can_delete: false,
          can_truncate: false,
          can_trigger: false,
        }))
        .sort((left, right) => left.relname.localeCompare(right.relname)),
    );
  });

  it('protege catálogo por filial com RLS e sem privilégio de DELETE no runtime', async () => {
    const [table] = await migrationClient.$queryRaw<
      Array<{
        relrowsecurity: boolean;
        relforcerowsecurity: boolean;
        runtime_is_owner: boolean;
        can_select: boolean;
        can_insert: boolean;
        can_update: boolean;
        can_delete: boolean;
      }>
    >`
      SELECT
        c.relrowsecurity,
        c.relforcerowsecurity,
        pg_get_userbyid(c.relowner) = 'korus_runtime' AS runtime_is_owner,
        has_table_privilege('korus_runtime', c.oid, 'SELECT') AS can_select,
        has_table_privilege('korus_runtime', c.oid, 'INSERT') AS can_insert,
        has_table_privilege('korus_runtime', c.oid, 'UPDATE') AS can_update,
        has_table_privilege('korus_runtime', c.oid, 'DELETE') AS can_delete
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = 'produtos'
    `;
    expect(table).toEqual({
      relrowsecurity: true,
      relforcerowsecurity: true,
      runtime_is_owner: false,
      can_select: true,
      can_insert: true,
      can_update: true,
      can_delete: false,
    });

    const policies = await migrationClient.$queryRaw<
      Array<{ policyname: string; cmd: string; roles: string[] }>
    >`
      SELECT policyname, cmd, roles::text[]
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'produtos'
      ORDER BY policyname
    `;
    expect(policies).toEqual([
      {
        policyname: 'produtos_insert',
        cmd: 'INSERT',
        roles: ['korus_runtime'],
      },
      {
        policyname: 'produtos_migrator',
        cmd: 'ALL',
        roles: ['korus_migrator'],
      },
      {
        policyname: 'produtos_select',
        cmd: 'SELECT',
        roles: ['korus_runtime'],
      },
      {
        policyname: 'produtos_update',
        cmd: 'UPDATE',
        roles: ['korus_runtime'],
      },
    ]);
  });

  it('isola leituras dos tenants A e B mesmo sem filtro explícito', async () => {
    const tenantA = await criarTenantCompleto('A');
    const tenantB = await criarTenantCompleto('B');

    const [registrosDoTenantA, registrosDoTenantB] = await Promise.all([
      consultarRegistrosDoTenant(tenantA.empresa.id),
      consultarRegistrosDoTenant(tenantB.empresa.id),
    ]);

    expect(registrosDoTenantA).toEqual({
      empresas: [{ id: tenantA.empresa.id }],
      filiais: [{ id: tenantA.filial.id }],
      usuarios: [{ id: tenantA.usuario.id }],
      credenciais: [{ id: tenantA.credencial.id }],
      historicos: [{ id: tenantA.historico.id }],
    });
    expect(registrosDoTenantB).toEqual({
      empresas: [{ id: tenantB.empresa.id }],
      filiais: [{ id: tenantB.filial.id }],
      usuarios: [{ id: tenantB.usuario.id }],
      credenciais: [{ id: tenantB.credencial.id }],
      historicos: [{ id: tenantB.historico.id }],
    });
  });

  it('SELECT falha sem contexto em todas as tabelas protegidas', async () => {
    await criarTenantCompleto('A');
    const consultas: Array<
      (transaction: Prisma.TransactionClient) => Promise<unknown>
    > = [
      (transaction) => transaction.empresa.findMany(),
      (transaction) => transaction.filial.findMany(),
      (transaction) => transaction.usuario.findMany(),
      (transaction) => transaction.usuarioCredencial.findMany(),
      (transaction) => transaction.usuarioFilialHistorico.findMany(),
    ];

    for (const consulta of consultas) {
      await expect(
        globalTransactions.execute(prismaTransactionOperation(consulta)),
      ).rejects.toThrow();
    }
  });

  it('rejeita contexto inválido e INSERT com empresa incompatível', async () => {
    const tenantA = await criarEmpresaComFilial('A');
    const tenantB = await criarEmpresaComFilial('B');

    await expect(
      globalTransactions.execute(
        prismaTransactionOperation(async (transaction) => {
          await transaction.$queryRaw`
            SELECT set_config('app.current_empresa_id', 'invalido', true)
          `;
          return transaction.filial.count();
        }),
      ),
    ).rejects.toThrow();

    await expect(
      tenantTransactions.execute(
        trustedEmpresaId(tenantA.empresa.id),
        prismaTransactionOperation((transaction) =>
          transaction.filial.create({
            data: {
              empresaId: tenantB.empresa.id,
              nome: 'Filial incompatível',
              cnpj: '11222333000343',
              endereco: 'Rua incompatível',
              contato: 'incompativel@empresa.test',
            },
          }),
        ),
      ),
    ).rejects.toThrow(/row-level security|P2004|policy/i);
  });

  it('permite escrita legítima somente no tenant do contexto', async () => {
    const tenantA = await criarEmpresaComFilial('A');
    const tenantB = await criarEmpresaComFilial('B');

    const filialCriada = await tenantTransactions.execute(
      trustedEmpresaId(tenantA.empresa.id),
      prismaTransactionOperation((transaction) =>
        transaction.filial.create({
          data: {
            empresaId: tenantA.empresa.id,
            nome: 'Filial adicional A',
            cnpj: '11222333000343',
            endereco: 'Rua adicional A',
            contato: 'adicional-a@empresa.test',
          },
          select: { id: true, empresaId: true },
        }),
      ),
    );

    await expect(
      tenantTransactions.execute(
        trustedEmpresaId(tenantA.empresa.id),
        prismaTransactionOperation((transaction) =>
          transaction.filial.findUnique({
            where: { id: filialCriada.id },
            select: { empresaId: true },
          }),
        ),
      ),
    ).resolves.toEqual({ empresaId: tenantA.empresa.id });
    await expect(
      tenantTransactions.execute(
        trustedEmpresaId(tenantB.empresa.id),
        prismaTransactionOperation((transaction) =>
          transaction.filial.findUnique({
            where: { id: filialCriada.id },
            select: { empresaId: true },
          }),
        ),
      ),
    ).resolves.toBeNull();
  });

  it('INSERT rejeita tenant incompatível em todas as tabelas protegidas', async () => {
    const tenantA = await criarEmpresaComFilial('A');
    const tenantB = await criarEmpresaComFilial('B');
    const usuarioB = await migrationClient.usuario.create({
      data: {
        email: 'insert-b@empresa.test',
        nome: 'Usuário B',
        perfil: 'OPERACIONAL',
        empresaId: tenantB.empresa.id,
        filialId: tenantB.filial.id,
      },
    });

    const insercoesIncompativeis: Array<() => Promise<unknown>> = [
      () =>
        tenantTransactions.execute(
          trustedEmpresaId(tenantA.empresa.id),
          prismaTransactionOperation((transaction) =>
            transaction.empresa.create({
              data: { ...cadastroPersistidoParaTeste(), id: randomUUID() },
            }),
          ),
        ),
      () =>
        tenantTransactions.execute(
          trustedEmpresaId(tenantA.empresa.id),
          prismaTransactionOperation((transaction) =>
            transaction.filial.create({
              data: {
                empresaId: tenantB.empresa.id,
                nome: 'Filial incompatível',
                cnpj: '11222333000343',
                endereco: 'Rua incompatível',
                contato: 'incompativel@empresa.test',
              },
            }),
          ),
        ),
      () =>
        tenantTransactions.execute(
          trustedEmpresaId(tenantA.empresa.id),
          prismaTransactionOperation((transaction) =>
            transaction.usuario.create({
              data: {
                email: 'cross-tenant@empresa.test',
                nome: 'Usuário incompatível',
                perfil: 'ADMINISTRADOR',
                empresaId: tenantB.empresa.id,
              },
            }),
          ),
        ),
      () =>
        tenantTransactions.execute(
          trustedEmpresaId(tenantA.empresa.id),
          prismaTransactionOperation((transaction) =>
            transaction.usuarioCredencial.create({
              data: { usuarioId: usuarioB.id, senhaHash: 'hash-incompatível' },
            }),
          ),
        ),
      () =>
        tenantTransactions.execute(
          trustedEmpresaId(tenantA.empresa.id),
          prismaTransactionOperation((transaction) =>
            transaction.usuarioFilialHistorico.create({
              data: {
                usuarioId: usuarioB.id,
                empresaId: tenantA.empresa.id,
                filialId: tenantA.filial.id,
              },
            }),
          ),
        ),
    ];

    for (const inserir of insercoesIncompativeis) {
      await expect(inserir()).rejects.toThrow(
        /row-level security|P2004|policy/i,
      );
    }
  });

  it('limita UPDATE de credenciais aos usuários visíveis pelo tenant', async () => {
    const tenantA = await criarEmpresaComFilial('A');
    const tenantB = await criarEmpresaComFilial('B');
    const usuarioA = await migrationClient.usuario.create({
      data: {
        email: 'a@empresa.test',
        nome: 'Usuário A',
        perfil: 'ADMINISTRADOR',
        empresaId: tenantA.empresa.id,
      },
    });
    const usuarioB = await migrationClient.usuario.create({
      data: {
        email: 'b@empresa.test',
        nome: 'Usuário B',
        perfil: 'ADMINISTRADOR',
        empresaId: tenantB.empresa.id,
      },
    });
    await migrationClient.usuarioCredencial.createMany({
      data: [
        { usuarioId: usuarioA.id, senhaHash: 'hash-a' },
        { usuarioId: usuarioB.id, senhaHash: 'hash-b' },
      ],
    });

    const resultado = await tenantTransactions.execute(
      trustedEmpresaId(tenantA.empresa.id),
      prismaTransactionOperation((transaction) =>
        transaction.usuarioCredencial.updateMany({
          data: { algoritmo: 'scrypt-v2' },
        }),
      ),
    );
    const credenciais = await migrationClient.usuarioCredencial.findMany({
      orderBy: { usuarioId: 'asc' },
      select: { usuarioId: true, algoritmo: true },
    });

    expect(resultado.count).toBe(1);
    expect(credenciais).toEqual(
      expect.arrayContaining([
        { usuarioId: usuarioA.id, algoritmo: 'scrypt-v2' },
        { usuarioId: usuarioB.id, algoritmo: 'scrypt' },
      ]),
    );
  });

  it('UPDATE direto não alcança credencial de outro tenant', async () => {
    const tenantA = await criarTenantCompleto('A');
    const tenantB = await criarTenantCompleto('B');

    await expect(
      tenantTransactions.execute(
        trustedEmpresaId(tenantA.empresa.id),
        prismaTransactionOperation((transaction) =>
          transaction.usuarioCredencial.update({
            where: { id: tenantB.credencial.id },
            data: { algoritmo: 'scrypt-cross-tenant' },
          }),
        ),
      ),
    ).rejects.toThrow(/P2025|record.*not found|not found/i);

    await expect(
      migrationClient.usuarioCredencial.findUniqueOrThrow({
        where: { id: tenantB.credencial.id },
        select: { algoritmo: true },
      }),
    ).resolves.toEqual({ algoritmo: 'scrypt' });
  });

  it('UPDATE permanece negado nas tabelas sem necessidade de alteração pelo runtime', async () => {
    const tenantA = await criarTenantCompleto('A');
    const atualizacoes: Array<() => Promise<unknown>> = [
      () =>
        tenantTransactions.execute(
          trustedEmpresaId(tenantA.empresa.id),
          prismaTransactionOperation((transaction) =>
            transaction.empresa.update({
              where: { id: tenantA.empresa.id },
              data: { status: 'BLOQUEADA' },
            }),
          ),
        ),
      () =>
        tenantTransactions.execute(
          trustedEmpresaId(tenantA.empresa.id),
          prismaTransactionOperation((transaction) =>
            transaction.filial.update({
              where: { id: tenantA.filial.id },
              data: { nome: 'Alteração indevida' },
            }),
          ),
        ),
      () =>
        tenantTransactions.execute(
          trustedEmpresaId(tenantA.empresa.id),
          prismaTransactionOperation((transaction) =>
            transaction.usuario.update({
              where: { id: tenantA.usuario.id },
              data: { nome: 'Alteração indevida' },
            }),
          ),
        ),
      () =>
        tenantTransactions.execute(
          trustedEmpresaId(tenantA.empresa.id),
          prismaTransactionOperation((transaction) =>
            transaction.usuarioFilialHistorico.update({
              where: { id: tenantA.historico.id },
              data: { encerradoEm: new Date() },
            }),
          ),
        ),
    ];

    for (const atualizar of atualizacoes) {
      await expect(atualizar()).rejects.toThrow(/permission denied|P2010/i);
    }
  });

  it('DELETE permanece negado em todas as tabelas protegidas', async () => {
    const tenantA = await criarTenantCompleto('A');
    const exclusoes: Array<() => Promise<unknown>> = [
      () =>
        tenantTransactions.execute(
          trustedEmpresaId(tenantA.empresa.id),
          prismaTransactionOperation((transaction) =>
            transaction.usuarioFilialHistorico.delete({
              where: { id: tenantA.historico.id },
            }),
          ),
        ),
      () =>
        tenantTransactions.execute(
          trustedEmpresaId(tenantA.empresa.id),
          prismaTransactionOperation((transaction) =>
            transaction.usuarioCredencial.delete({
              where: { id: tenantA.credencial.id },
            }),
          ),
        ),
      () =>
        tenantTransactions.execute(
          trustedEmpresaId(tenantA.empresa.id),
          prismaTransactionOperation((transaction) =>
            transaction.usuario.delete({ where: { id: tenantA.usuario.id } }),
          ),
        ),
      () =>
        tenantTransactions.execute(
          trustedEmpresaId(tenantA.empresa.id),
          prismaTransactionOperation((transaction) =>
            transaction.filial.delete({ where: { id: tenantA.filial.id } }),
          ),
        ),
      () =>
        tenantTransactions.execute(
          trustedEmpresaId(tenantA.empresa.id),
          prismaTransactionOperation((transaction) =>
            transaction.empresa.delete({ where: { id: tenantA.empresa.id } }),
          ),
        ),
    ];

    for (const excluir of exclusoes) {
      await expect(excluir()).rejects.toThrow(/permission denied|P2010/i);
    }
  });

  it('rejeita histórico com usuário pertencente a outro tenant', async () => {
    const tenantA = await criarEmpresaComFilial('A');
    const tenantB = await criarEmpresaComFilial('B');
    const usuarioB = await migrationClient.usuario.create({
      data: {
        email: 'historico-b@empresa.test',
        nome: 'Usuário B',
        perfil: 'OPERACIONAL',
        empresaId: tenantB.empresa.id,
        filialId: tenantB.filial.id,
      },
    });

    await expect(
      tenantTransactions.execute(
        trustedEmpresaId(tenantA.empresa.id),
        prismaTransactionOperation((transaction) =>
          transaction.usuarioFilialHistorico.create({
            data: {
              usuarioId: usuarioB.id,
              empresaId: tenantA.empresa.id,
              filialId: tenantA.filial.id,
            },
          }),
        ),
      ),
    ).rejects.toThrow(/row-level security|P2004|policy/i);
  });
});
