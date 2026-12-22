import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { verificarSenha } from '../src/identidades/domain/senha.js';
import { BootstrapSuperAdminService } from '../src/bootstrap-super-admin/bootstrap-super-admin.service.js';
import {
  BootstrapSuperAdminConfigurationError,
  BootstrapSuperAdminEmailConflictError,
} from '../src/bootstrap-super-admin/bootstrap-super-admin.errors.js';
import { PrismaBootstrapSuperAdminRepository } from '../src/bootstrap-super-admin/infrastructure/prisma-bootstrap-super-admin.repository.js';
import { AuthService } from '../src/auth/auth.service.js';
import { LoginRateLimitService } from '../src/auth/login-rate-limit.service.js';
import { LoginRateLimitConfig } from '../src/auth/login-rate-limit.config.js';
import { PrismaLoginRateLimitRepository } from '../src/auth/prisma-login-rate-limit.repository.js';
import { LoginTelemetry } from '../src/auth/login-telemetry.js';
import { PrismaAuthRepository } from '../src/auth/prisma-auth.repository.js';
import {
  PrismaGlobalTransactionExecutor,
  PrismaTenantTransactionExecutor,
} from '../src/database/prisma-transaction-executors.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { cadastroEmpresaParaTeste } from './empresa-cadastro.fixture.js';

const input = {
  nome: 'Super Admin Inicial',
  email: 'bootstrap@korus.test',
  senha: 'senha-exclusiva-do-bootstrap',
};

describe('bootstrap inicial do Super Admin em PostgreSQL real', () => {
  let pool: Pool;
  let database: PrismaClient;

  beforeAll(async () => {
    if (!process.env.TEST_MIGRATION_DATABASE_URL) {
      throw new Error('Banco descartável obrigatório.');
    }
    pool = new Pool({
      connectionString: process.env.TEST_MIGRATION_DATABASE_URL,
      max: 6,
    });
    database = new PrismaClient({ adapter: new PrismaPg(pool) });
    await database.$connect();
  });

  beforeEach(async () => {
    await database.$executeRaw`TRUNCATE TABLE public.inspecoes_venda, public.estornos_venda, public.itens_pos_venda, public.operacoes_pos_venda, public.pagamentos_venda, public.aprovacoes_comerciais_venda, public.politicas_comerciais_venda, public.reservas_venda, public.politicas_reserva, public.custos_itens_venda, public.itens_venda_unidades, public.itens_venda, public.chaves_vendas, public.vendas, public.clientes, public.login_limites, public.login_admissoes, public.login_telemetria, public.ordens_servico_anexos, public.trocas_email, public.ordens_servico_pecas_conferencias, public.ordens_servico_pecas_estornos, public.ordens_servico_pecas_utilizadas, public.ordens_servico_decisoes, public.ordens_servico_links_decisao, public.caixa_fechamento_contagens, public.caixa_fechamentos, public.ordens_servico_eventos_financeiros, public.caixa_movimentos, public.chaves_caixa, public.caixas, public.importacoes_produtos, public.ordens_servico_identificadores, public.ordens_servico_checklist_itens, public.ordens_servico_custodia_terceiros, public.ordens_servico_custodia_eventos, public.ordens_servico_proposta_itens, public.ordens_servico_propostas, public.ordens_servico_recibo_eventos, public.chaves_os, public.ordens_servico, public.reconciliacoes_estoque, public.chaves_estoque, public.movimentos_locais, public.saldos_locais, public.locais_estoque, public.recuperacoes_senha, public.convites_administrador, public.convite_limites, public.eventos_auditoria, public.eventos_autenticacao, public.sessoes, public.usuario_filial_historico, public.usuario_credenciais, public.usuarios, public.identificadores_imei, public.unidades_fisicas, public.movimentos_estoque, public.saldos_estoque, public.produtos, public.filiais, public.categorias, public.empresas_modulos, public.empresas_configuracoes_modulares, public.empresas`;
  });

  afterAll(async () => {
    await database?.$disconnect();
    await pool?.end();
  });

  function service(client = database) {
    return new BootstrapSuperAdminService(
      new PrismaBootstrapSuperAdminRepository(client),
    );
  }

  function criarEmpresaComFilial() {
    return database.$transaction(async (transaction) => {
      const cadastro = cadastroEmpresaParaTeste();
      const empresa = await transaction.empresa.create({
        data: cadastro,
      });
      await transaction.filial.create({
        data: {
          empresaId: empresa.id,
          nome: 'Centro',
          cnpj: cadastro.cnpj,
          endereco: 'Rua de Teste, 1',
          contato: 'teste@empresa.test',
        },
      });
      return empresa;
    });
  }

  it('cria identidade, credencial scrypt e auditoria atômicas sem sessão', async () => {
    await expect(service().execute(input)).resolves.toEqual({
      status: 'created',
    });

    const usuario = await database.usuario.findUniqueOrThrow({
      where: { email: input.email },
      include: { credencial: true },
    });
    expect(usuario).toMatchObject({
      perfil: 'SUPER_ADMIN',
      estado: 'ATIVA',
      habilitada: true,
      empresaId: null,
      filialId: null,
    });
    expect(usuario.credencial?.algoritmo).toBe('scrypt');
    await expect(
      verificarSenha(input.senha, usuario.credencial?.senhaHash ?? ''),
    ).resolves.toBe(true);

    const auditoria = await database.eventoAuditoria.findFirstOrThrow({
      where: { entidade: { not: 'LOCAL_ESTOQUE' } },
    });
    expect(auditoria).toMatchObject({
      atorTipo: 'SISTEMA',
      atorUsuarioId: null,
      atorIdentificadorTecnico: 'korus.bootstrap.super-admin',
      acao: 'CRIAR_SUPER_ADMIN_INICIAL',
      entidade: 'USUARIO',
      entidadeId: usuario.id,
      resultado: 'SUCESSO',
      escopo: 'ADMINISTRATIVO',
      empresaId: null,
      filialId: null,
    });
    const auditJson = JSON.stringify(auditoria);
    expect(auditJson).not.toContain(input.senha);
    expect(auditJson).not.toContain(usuario.credencial?.senhaHash);
    expect(await database.sessao.count()).toBe(0);
  });

  it('é idempotente e não redefine a credencial existente', async () => {
    await service().execute(input);

    await expect(
      service().execute({
        nome: 'Outro nome',
        email: 'outro@korus.test',
        senha: 'outra-senha',
      }),
    ).resolves.toEqual({ status: 'already-exists' });

    expect(
      await database.usuario.count({ where: { perfil: 'SUPER_ADMIN' } }),
    ).toBe(1);
    expect(await database.usuarioCredencial.count()).toBe(1);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(1);
    const credencial = await database.usuarioCredencial.findFirstOrThrow();
    await expect(
      verificarSenha(input.senha, credencial.senhaHash),
    ).resolves.toBe(true);
    await expect(
      verificarSenha('outra-senha', credencial.senhaHash),
    ).resolves.toBe(false);
  });

  it('gera credencial aceita pelo serviço real de login', async () => {
    await service().execute(input);
    if (!process.env.TEST_DATABASE_URL) {
      throw new Error('Credencial de runtime descartável obrigatória.');
    }
    const runtime = new PrismaService({
      url: process.env.TEST_DATABASE_URL,
      poolMax: 1,
    });

    try {
      await runtime.onModuleInit();
      const limiterRepository = new PrismaLoginRateLimitRepository(new PrismaGlobalTransactionExecutor(runtime));
      const telemetry = new LoginTelemetry(limiterRepository);
      const auth = new AuthService(
        new PrismaAuthRepository(
          new PrismaGlobalTransactionExecutor(runtime),
          new PrismaTenantTransactionExecutor(runtime),
        ),
        new LoginRateLimitService(new LoginRateLimitConfig(), limiterRepository, telemetry),
        telemetry,
      );
      const login = await auth.login(input.email, input.senha, '127.0.0.1');

      expect(login.identidade).toMatchObject({
        perfil: 'SUPER_ADMIN',
        empresaId: null,
        filialId: null,
      });
      expect(Buffer.from(login.token, 'base64url')).toHaveLength(32);
      expect(await database.sessao.count()).toBe(1);
      expect(
        await database.eventoAutenticacao.count({ where: { acao: 'LOGIN' } }),
      ).toBe(1);
    } finally {
      await runtime.onModuleDestroy();
    }
  });

  it('serializa duas execuções concorrentes e cria somente uma conta', async () => {
    const results = await Promise.all([
      service().execute(input),
      service().execute({
        nome: 'Concorrente',
        email: 'concorrente@korus.test',
        senha: 'senha-concorrente',
      }),
    ]);

    expect(results.map(({ status }) => status).sort()).toEqual([
      'already-exists',
      'created',
    ]);
    expect(
      await database.usuario.count({ where: { perfil: 'SUPER_ADMIN' } }),
    ).toBe(1);
    expect(await database.usuarioCredencial.count()).toBe(1);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(1);
  });

  it('rejeita conflito global de e-mail sem alterar a identidade existente', async () => {
    const empresa = await criarEmpresaComFilial();
    await database.usuario.create({
      data: {
        email: input.email,
        nome: 'Administrador existente',
        perfil: 'ADMINISTRADOR',
        estado: 'ATIVA',
        habilitada: true,
        empresaId: empresa.id,
      },
    });

    await expect(service().execute(input)).rejects.toBeInstanceOf(
      BootstrapSuperAdminEmailConflictError,
    );
    expect(await database.usuario.count()).toBe(1);
    expect(await database.usuarioCredencial.count()).toBe(0);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(0);
  });

  it('recusa a credencial comum de runtime antes de tentar provisionar', async () => {
    if (!process.env.TEST_DATABASE_URL) {
      throw new Error('Credencial de runtime descartável obrigatória.');
    }
    const runtimePool = new Pool({
      connectionString: process.env.TEST_DATABASE_URL,
      max: 1,
    });
    const runtime = new PrismaClient({ adapter: new PrismaPg(runtimePool) });
    try {
      await runtime.$connect();
      await expect(service(runtime).execute(input)).rejects.toBeInstanceOf(
        BootstrapSuperAdminConfigurationError,
      );
      expect(await database.usuario.count()).toBe(0);
    } finally {
      await runtime.$disconnect();
      await runtimePool.end();
    }
  });

  it('reverte identidade e credencial quando a auditoria falha', async () => {
    await database.$executeRawUnsafe(`
      CREATE FUNCTION public.korus_test_rejeitar_auditoria_bootstrap()
      RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.acao = 'CRIAR_SUPER_ADMIN_INICIAL' THEN
          RAISE EXCEPTION 'falha de auditoria controlada';
        END IF;
        RETURN NEW;
      END
      $$;
      CREATE TRIGGER korus_test_rejeitar_auditoria_bootstrap
      BEFORE INSERT ON public.eventos_auditoria
      FOR EACH ROW EXECUTE FUNCTION public.korus_test_rejeitar_auditoria_bootstrap();
    `);

    try {
      await expect(service().execute(input)).rejects.toBeTruthy();
      expect(await database.usuario.count()).toBe(0);
      expect(await database.usuarioCredencial.count()).toBe(0);
      expect(
        await database.eventoAuditoria.count({
          where: { entidade: { not: 'LOCAL_ESTOQUE' } },
        }),
      ).toBe(0);
    } finally {
      await database.$executeRawUnsafe(`
        DROP TRIGGER IF EXISTS korus_test_rejeitar_auditoria_bootstrap
          ON public.eventos_auditoria;
        DROP FUNCTION IF EXISTS public.korus_test_rejeitar_auditoria_bootstrap();
      `);
    }
  });

  it('não altera contas ou sessões existentes', async () => {
    const empresa = await criarEmpresaComFilial();
    const existing = await database.usuario.create({
      data: {
        email: 'admin-existente@korus.test',
        nome: 'Administrador existente',
        perfil: 'ADMINISTRADOR',
        estado: 'ATIVA',
        habilitada: true,
        empresaId: empresa.id,
        credencial: { create: { senhaHash: 'scrypt$existente$inalterado' } },
      },
    });
    await database.sessao.create({
      data: { tokenHash: 'a'.repeat(64), usuarioId: existing.id },
    });
    const before = await database.usuario.findUniqueOrThrow({
      where: { id: existing.id },
    });

    await service().execute(input);

    expect(
      await database.usuario.findUniqueOrThrow({ where: { id: existing.id } }),
    ).toEqual(before);
    expect(
      await database.sessao.count({ where: { usuarioId: existing.id } }),
    ).toBe(1);
  });
});
