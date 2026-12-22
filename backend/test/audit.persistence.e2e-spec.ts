import { cadastroEmpresaParaTeste } from './empresa-cadastro.fixture.js';
import { PrismaPg } from '@prisma/adapter-pg';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { PrismaService } from '../src/database/prisma.service.js';
import {
  PrismaGlobalTransactionExecutor,
  PrismaInternalTenantTransactionExecutor,
  PrismaTenantTransactionExecutor,
  prismaTransactionOperation,
} from '../src/database/prisma-transaction-executors.js';
import type {
  TrustedEmpresaId,
  TrustedFilialId,
} from '../src/database/transaction-executors.js';
import { PrismaAuditRepositoryFactory } from '../src/audit/infrastructure/prisma-audit.repository.js';
import type { AuditActor, AuditEvent } from '../src/audit/audit.repository.js';
import { CriarEmpresaService } from '../src/empresas/application/criar-empresa.service.js';
import { PrismaEmpresasRepository } from '../src/empresas/infrastructure/prisma-empresas.repository.js';
import { Cnpj } from '../src/empresas/domain/cnpj.js';
import { minimizeAuditText } from '../src/audit/audit-text.js';

const filial = {
  nome: 'Loja Centro',
  cnpj: '11222333000181',
  endereco: 'Rua Central',
  contato: 'contato@test',
};

const atorTecnico = {
  tipo: 'SISTEMA',
  identificadorTecnico: 'korus.foundation',
} as const satisfies AuditActor;

describe('auditoria transacional em PostgreSQL real', () => {
  let runtime: PrismaService;
  let pool: Pool;
  let runtimePool: Pool;
  let database: PrismaClient;
  let repository: PrismaEmpresasRepository;
  let service: CriarEmpresaService;
  const audit = new PrismaAuditRepositoryFactory();

  beforeAll(async () => {
    if (
      !process.env.TEST_DATABASE_URL ||
      !process.env.TEST_MIGRATION_DATABASE_URL
    ) {
      throw new Error('Banco descartável obrigatório.');
    }
    runtime = new PrismaService({ url: process.env.TEST_DATABASE_URL });
    await runtime.onModuleInit();
    pool = new Pool({
      connectionString: process.env.TEST_MIGRATION_DATABASE_URL,
    });
    runtimePool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    database = new PrismaClient({ adapter: new PrismaPg(pool) });
    repository = new PrismaEmpresasRepository(
      new PrismaInternalTenantTransactionExecutor(runtime),
      audit,
    );
    service = new CriarEmpresaService(repository);
  });

  beforeEach(async () => {
    await database.$executeRaw`TRUNCATE TABLE public.inspecoes_venda, public.estornos_venda, public.itens_pos_venda, public.operacoes_pos_venda, public.pagamentos_venda, public.aprovacoes_comerciais_venda, public.politicas_comerciais_venda, public.reservas_venda, public.politicas_reserva, public.custos_itens_venda, public.itens_venda_unidades, public.itens_venda, public.chaves_vendas, public.vendas, public.clientes, public.login_limites, public.login_admissoes, public.login_telemetria, public.ordens_servico_anexos, public.trocas_email, public.ordens_servico_pecas_conferencias, public.ordens_servico_pecas_estornos, public.ordens_servico_pecas_utilizadas, public.ordens_servico_decisoes, public.ordens_servico_links_decisao, public.caixa_fechamento_contagens, public.caixa_fechamentos, public.ordens_servico_eventos_financeiros, public.caixa_movimentos, public.chaves_caixa, public.caixas, public.importacoes_produtos, public.ordens_servico_identificadores, public.ordens_servico_checklist_itens, public.ordens_servico_custodia_terceiros, public.ordens_servico_custodia_eventos, public.ordens_servico_proposta_itens, public.ordens_servico_propostas, public.ordens_servico_recibo_eventos, public.chaves_os, public.ordens_servico, public.reconciliacoes_estoque, public.chaves_estoque, public.movimentos_locais, public.saldos_locais, public.locais_estoque, public.recuperacoes_senha, public.convites_administrador, public.convite_limites, public.eventos_auditoria, public.eventos_autenticacao, public.sessoes, public.usuario_filial_historico, public.usuario_credenciais, public.usuarios, public.identificadores_imei, public.unidades_fisicas, public.movimentos_estoque, public.saldos_estoque, public.produtos, public.filiais, public.categorias, public.empresas_modulos, public.empresas_configuracoes_modulares, public.empresas`;
  });

  afterAll(async () => {
    await runtime?.onModuleDestroy();
    await database?.$disconnect();
    await pool?.end();
    await runtimePool?.end();
  });

  function event(empresaId: string): AuditEvent {
    return {
      ator: atorTecnico,
      acao: 'CRIAR_EMPRESA',
      entidade: 'EMPRESA',
      entidadeId: empresaId,
      resultado: 'SUCESSO',
      escopo: 'ADMINISTRATIVO',
      empresaId,
      filialId: null,
      antes: null,
      depois: { status: 'ATIVA' },
    };
  }

  function create(cnpj = filial.cnpj) {
    return service.execute({
      ...cadastroEmpresaParaTeste(cnpj),
      primeiraFilial: { ...filial, cnpj },
    });
  }

  it('persiste evento com ator técnico, identificador, horário, contexto e alterações junto à criação', async () => {
    const start = Date.now();
    const created = await create();
    const events = await database.eventoAuditoria.findMany({
      where: { entidade: { not: 'LOCAL_ESTOQUE' } },
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      atorTipo: 'SISTEMA',
      atorUsuarioId: null,
      atorIdentificadorTecnico: 'korus.foundation',
      acao: 'CRIAR_EMPRESA',
      entidade: 'EMPRESA',
      entidadeId: created.empresa.id,
      resultado: 'SUCESSO',
      escopo: 'ADMINISTRATIVO',
      empresaId: created.empresa.id,
      filialId: null,
      antes: null,
      depois: { status: 'ATIVA', primeiraFilialCriada: true },
    });
    expect(events[0].id).toMatch(/^[0-9a-f-]{36}$/);
    expect(events[0].ocorridoEm.getTime()).toBeGreaterThanOrEqual(start);
    expect(events[0].ocorridoEm.getTime()).toBeLessThanOrEqual(Date.now());
    expect(await database.empresa.count()).toBe(1);
    expect(await database.filial.count()).toBe(1);
    expect(await database.usuario.count()).toBe(0);
    expect(await database.usuarioCredencial.count()).toBe(0);
    expect(await database.sessao.count()).toBe(0);
    // No individual branch registration data in administrative audit.
    expect(JSON.stringify(events)).not.toContain(filial.contato);
    // Company CNPJ is administrative, even when shared with the matrix branch.
    expect(events[0].depois).toMatchObject({ cnpj: filial.cnpj });
  });

  it('falha real da auditoria provoca rollback da empresa e da filial', async () => {
    await pool.query(
      'REVOKE INSERT ON public.eventos_auditoria FROM korus_runtime',
    );
    try {
      await expect(create()).rejects.toThrow();
      expect(await database.empresa.count()).toBe(0);
      expect(await database.filial.count()).toBe(0);
      expect(
        await database.eventoAuditoria.count({
          where: { entidade: { not: 'LOCAL_ESTOQUE' } },
        }),
      ).toBe(0);
    } finally {
      await pool.query(
        'GRANT INSERT ON public.eventos_auditoria TO korus_runtime',
      );
    }
  });

  it('falha da mutação não deixa evento órfão', async () => {
    await create();
    await expect(create()).rejects.toThrow(/P2002|Unique constraint/);
    expect(await database.empresa.count()).toBe(1);
    expect(await database.filial.count()).toBe(1);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(1);
  });

  it('reverte evento já inserido se uma mutação subsequente falhar', async () => {
    await expect(
      repository.transaction(async (tx) => {
        const empresa = await tx.criarEmpresa(cadastroEmpresaParaTeste());
        await tx.criarFilial(empresa.id, {
          ...filial,
          cnpj: Cnpj.from(filial.cnpj),
        });
        await tx.auditoria.append(event(empresa.id));
        await tx.criarFilial(empresa.id, {
          ...filial,
          cnpj: Cnpj.from(filial.cnpj),
        });
      }),
    ).rejects.toThrow(/P2002|Unique constraint/);
    expect(await database.empresa.count()).toBe(0);
    expect(await database.filial.count()).toBe(0);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(0);
  });

  it('falha de constraint diferida no commit também reverte o evento', async () => {
    await expect(
      repository.transaction(async (tx) => {
        const empresa = await tx.criarEmpresa(cadastroEmpresaParaTeste());
        await tx.auditoria.append(event(empresa.id));
      }),
    ).rejects.toThrow(/empresa deve possuir ao menos uma filial ativa/);
    expect(await database.empresa.count()).toBe(0);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(0);
  });

  it('empresa, filial e auditoria observam o mesmo txid, PID e contexto de tenant', async () => {
    // Test-only observer, installed by the migrator in the disposable database.
    // Observes the actual inserts without replacing any runtime repository.
    await pool.query(`
      CREATE TABLE public.audit_transaction_probe (entity TEXT, txid BIGINT, pid INTEGER, tenant TEXT);
      CREATE FUNCTION public.audit_transaction_probe_insert() RETURNS TRIGGER
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
      BEGIN
        INSERT INTO public.audit_transaction_probe VALUES (
          TG_TABLE_NAME, txid_current(), pg_backend_pid(), current_setting('app.current_empresa_id')
        );
        RETURN NEW;
      END $$;
      CREATE TRIGGER audit_probe_empresa AFTER INSERT ON public.empresas
        FOR EACH ROW EXECUTE FUNCTION public.audit_transaction_probe_insert();
      CREATE TRIGGER audit_probe_filial AFTER INSERT ON public.filiais
        FOR EACH ROW EXECUTE FUNCTION public.audit_transaction_probe_insert();
      CREATE TRIGGER audit_probe_event AFTER INSERT ON public.eventos_auditoria
        FOR EACH ROW EXECUTE FUNCTION public.audit_transaction_probe_insert();
    `);
    try {
      const created = await create();
      const { rows } = await pool.query<{
        entity: string;
        txid: string;
        pid: number;
        tenant: string;
      }>('SELECT * FROM public.audit_transaction_probe');
      expect(rows.map((row) => row.entity).sort()).toEqual([
        'empresas',
        'eventos_auditoria',
        'eventos_auditoria',
        'filiais',
      ]);
      expect(new Set(rows.map((row) => row.txid)).size).toBe(1);
      expect(new Set(rows.map((row) => row.pid)).size).toBe(1);
      expect(new Set(rows.map((row) => row.tenant))).toEqual(
        new Set([created.empresa.id]),
      );
    } finally {
      await pool.query(`
        DROP TRIGGER audit_probe_empresa ON public.empresas;
        DROP TRIGGER audit_probe_filial ON public.filiais;
        DROP TRIGGER audit_probe_event ON public.eventos_auditoria;
        DROP FUNCTION public.audit_transaction_probe_insert();
        DROP TABLE public.audit_transaction_probe;
      `);
    }
  });

  it('remove segredos aninhados antes da gravação e preserva campos relevantes', async () => {
    await repository.transaction(async (tx) => {
      const empresa = await tx.criarEmpresa(cadastroEmpresaParaTeste());
      await tx.criarFilial(empresa.id, {
        ...filial,
        cnpj: Cnpj.from(filial.cnpj),
      });
      await tx.auditoria.append({
        ...event(empresa.id),
        antes: { senhaHash: 'SECRET_BEFORE', status: 'PENDENTE' },
        depois: {
          status: 'ATIVA',
          nested: [
            {
              token: 'SECRET_TOKEN',
              credentials: { value: 'SECRET_CREDENTIAL' },
              email: 'privado@empresa.test',
              cpf: '52998224725',
              imei: '490154203237518',
              cardNumber: '4111111111111111',
              ativa: true,
            },
          ],
          cookies: 'SECRET_COOKIE',
        },
      });
    });
    const persisted = await database.eventoAuditoria.findFirstOrThrow({
      where: { entidade: { not: 'LOCAL_ESTOQUE' } },
    });
    expect(persisted.antes).toEqual({ status: 'PENDENTE' });
    expect(persisted.depois).toEqual({
      status: 'ATIVA',
      nested: [{ credentials: {}, ativa: true }],
    });
    expect(JSON.stringify(persisted)).not.toContain('SECRET');
    for (const value of ['privado@empresa.test', '52998224725', '490154203237518', '4111111111111111']) expect(JSON.stringify(persisted)).not.toContain(value);
  });

  it('runtime não pode consultar, editar, excluir ou truncar eventos', async () => {
    await create();
    const [protection] = await database.$queryRaw<
      Array<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>
    >`
      SELECT relrowsecurity, relforcerowsecurity
      FROM pg_class
      WHERE oid = 'public.eventos_auditoria'::regclass
    `;
    expect(protection).toEqual({
      relrowsecurity: true,
      relforcerowsecurity: true,
    });
    for (const sql of [
      'SELECT * FROM public.eventos_auditoria',
      "UPDATE public.eventos_auditoria SET resultado = 'ALTERADO'",
      'DELETE FROM public.eventos_auditoria',
      'TRUNCATE TABLE public.login_limites, public.login_admissoes, public.login_telemetria, public.ordens_servico_pecas_conferencias, public.ordens_servico_pecas_estornos, public.ordens_servico_pecas_utilizadas, public.ordens_servico_decisoes, public.ordens_servico_links_decisao, public.importacoes_produtos, public.ordens_servico_identificadores, public.ordens_servico_checklist_itens, public.ordens_servico_custodia_terceiros, public.ordens_servico_custodia_eventos, public.ordens_servico_proposta_itens, public.ordens_servico_propostas, public.ordens_servico_recibo_eventos, public.chaves_os, public.ordens_servico, public.reconciliacoes_estoque, public.chaves_estoque, public.movimentos_locais, public.saldos_locais, public.locais_estoque, public.eventos_auditoria',
    ]) {
      await expect(runtimePool.query(sql)).rejects.toThrow(/permission denied/);
    }
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(1);
    expect(
      (
        await database.eventoAuditoria.findFirstOrThrow({
          where: { entidade: { not: 'LOCAL_ESTOQUE' } },
        })
      ).resultado,
    ).toBe('SUCESSO');
  });

  it.each([
    'Motivo pessoa@empresa.test', 'CPF 529.982.247-25', 'CPF 52998224725',
    'Contato (11) 99999-9999', 'Contato +55 11 99999-9999', 'Contato 11999999999',
    'IMEI 490154203237518', 'token=privado senha:privada cvv=123',
    '11111111-1111-4111-8111-111111111111', 'Ator ab123456-1234-4abc-8abc-123456789abc', '11222333000181',
  ])('MVP-10: SQL e TypeScript protegem o mesmo texto: %s', async (texto) => {
    const { rows } = await pool.query<{ texto: string }>('SELECT public.korus_auditoria_texto($1) AS texto', [texto]);
    expect(rows[0]?.texto).toBe(minimizeAuditText(texto));
  });

  it('rejeita gravação sem contexto e com empresa adulterada', async () => {
    const a = await create();
    const b = await create('11222333000262');
    await expect(
      new PrismaGlobalTransactionExecutor(runtime).execute(
        prismaTransactionOperation((tx) =>
          audit.forTransaction(tx).append(event(a.empresa.id)),
        ),
      ),
    ).rejects.toThrow();
    await expect(
      new PrismaInternalTenantTransactionExecutor(runtime).execute(
        a.empresa.id as TrustedEmpresaId,
        prismaTransactionOperation((tx) =>
          audit.forTransaction(tx).append(event(b.empresa.id)),
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(2);
  });

  it('constraints impedem filial de outra empresa e usuário inexistente', async () => {
    const a = await create();
    const b = await create('11222333000262');
    await expect(
      database.eventoAuditoria.create({
        data: {
          atorTipo: 'SISTEMA',
          atorUsuarioId: null,
          atorIdentificadorTecnico: 'korus.test',
          acao: 'CRIAR_EMPRESA',
          entidade: 'EMPRESA',
          entidadeId: a.empresa.id,
          resultado: 'SUCESSO',
          escopo: 'ADMINISTRATIVO',
          empresaId: a.empresa.id,
          filialId: b.primeiraFilial.id,
        },
      }),
    ).rejects.toThrow(/P2003|Foreign key constraint/);
    await expect(
      database.eventoAuditoria.create({
        data: {
          atorTipo: 'USUARIO',
          atorUsuarioId: randomUUID(),
          atorIdentificadorTecnico: null,
          acao: 'TESTAR_ATOR',
          entidade: 'EMPRESA',
          entidadeId: a.empresa.id,
          resultado: 'SUCESSO',
          escopo: 'ADMINISTRATIVO',
          empresaId: a.empresa.id,
          filialId: null,
        },
      }),
    ).rejects.toThrow(/P2003|Foreign key constraint/);
    expect(await database.empresa.count()).toBe(2);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(2);
  });

  it('constraint exige uma identificação de ator coerente com o tipo', async () => {
    const created = await create();
    const user = await database.usuario.create({
      data: {
        nome: 'Admin real',
        email: 'admin-real@test',
        perfil: 'ADMINISTRADOR',
        estado: 'ATIVA',
        habilitada: true,
        empresaId: created.empresa.id,
      },
    });
    const base = {
      acao: 'TESTAR_ATOR',
      entidade: 'EMPRESA',
      entidadeId: created.empresa.id,
      resultado: 'SUCESSO',
      escopo: 'ADMINISTRATIVO',
      empresaId: created.empresa.id,
      filialId: null,
    } as const;
    const invalidActors = [
      {
        atorTipo: 'USUARIO' as const,
        atorUsuarioId: null,
        atorIdentificadorTecnico: null,
      },
      {
        atorTipo: 'SISTEMA' as const,
        atorUsuarioId: null,
        atorIdentificadorTecnico: null,
      },
      {
        atorTipo: 'SISTEMA' as const,
        atorUsuarioId: null,
        atorIdentificadorTecnico: '   ',
      },
      {
        atorTipo: 'USUARIO' as const,
        atorUsuarioId: user.id,
        atorIdentificadorTecnico: 'korus.invalid',
      },
      {
        atorTipo: 'SISTEMA' as const,
        atorUsuarioId: user.id,
        atorIdentificadorTecnico: 'korus.invalid',
      },
    ];

    for (const invalidActor of invalidActors) {
      await expect(
        database.eventoAuditoria.create({
          data: { ...base, ...invalidActor },
        }),
      ).rejects.toThrow(/P2004|constraint/i);
    }
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(1);
  });

  it('participa do executor autenticado existente e restringe ator, filial e escopo', async () => {
    const created = await create();
    const user = await database.usuario.create({
      data: {
        nome: 'Admin',
        email: 'tenant@test',
        perfil: 'ADMINISTRADOR',
        estado: 'ATIVA',
        habilitada: true,
        empresaId: created.empresa.id,
      },
    });
    const empresaId = created.empresa.id as TrustedEmpresaId;
    const filialId = created.primeiraFilial.id as TrustedFilialId;
    const authorization = {
      usuarioId: user.id,
      perfil: 'ADMINISTRADOR' as const,
      filialId,
      access: 'READ_WRITE' as const,
    };
    const executor = new PrismaTenantTransactionExecutor(runtime);
    const operational: AuditEvent = {
      ...event(empresaId),
      ator: { tipo: 'USUARIO', usuarioId: user.id },
      filialId,
      escopo: 'OPERACIONAL',
      acao: 'ATUALIZAR_FILIAL',
      entidade: 'FILIAL',
      entidadeId: filialId,
    };
    const append = (value: AuditEvent) =>
      executor.execute(
        empresaId,
        prismaTransactionOperation((tx) =>
          audit.forTransaction(tx).append(value),
        ),
        authorization,
      );
    await append(operational);
    await expect(
      database.eventoAuditoria.findFirstOrThrow({
        where: { acao: 'ATUALIZAR_FILIAL' },
        select: {
          atorTipo: true,
          atorUsuarioId: true,
          atorIdentificadorTecnico: true,
        },
      }),
    ).resolves.toEqual({
      atorTipo: 'USUARIO',
      atorUsuarioId: user.id,
      atorIdentificadorTecnico: null,
    });
    for (const value of [
      { ...operational, ator: atorTecnico },
      { ...operational, filialId: null },
      { ...operational, escopo: 'COMERCIAL' as const },
    ]) {
      await expect(append(value)).rejects.toThrow(/row-level security/);
    }
    await expect(
      executor.execute(
        empresaId,
        prismaTransactionOperation((tx) =>
          audit.forTransaction(tx).append(operational),
        ),
        { ...authorization, filialId: null, access: 'READ_ONLY' },
      ),
    ).rejects.toThrow(/read-only transaction/);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(2);
  });
});
