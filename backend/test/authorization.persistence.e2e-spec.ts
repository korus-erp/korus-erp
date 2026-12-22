import { cadastroPersistidoParaTeste } from './empresa-cadastro.fixture.js';
import { Controller, Get, Post, Req } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import type { FastifyRequest } from 'fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import {
  PrismaClient,
  type UsuarioPerfil,
} from '../src/generated/prisma/client.js';
import { AuthModule } from '../src/auth/auth.module.js';
import { AuthService } from '../src/auth/auth.service.js';
import type {
  AuthorizationRequest,
  ConsolidatedAuthorizationContext,
  FilialAuthorizationContext,
  TenantAuthorizationContext,
} from '../src/authorization/authorization-context.js';
import {
  RequireConsolidatedRead,
  RequireFilialAccess,
  RequireGlobalAccess,
} from '../src/authorization/authorization.decorators.js';
import { AuthorizationRepository } from '../src/authorization/authorization.repository.js';
import { AuthorizedTenantTransactionExecutor } from '../src/authorization/authorized-transaction-executor.js';
import { ConsolidatedReadGuard } from '../src/authorization/consolidated-read.guard.js';
import { EmpresaGuard } from '../src/authorization/empresa.guard.js';
import { FilialGuard } from '../src/authorization/filial.guard.js';
import { GlobalContextGuard } from '../src/authorization/global-context.guard.js';
import { PrismaAuthorizationRepository } from '../src/authorization/prisma-authorization.repository.js';
import { ProfileGuard } from '../src/authorization/profile.guard.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import { DatabaseModule } from '../src/database/database.module.js';
import { prismaTransactionOperation } from '../src/database/prisma-transaction-executors.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { criarHashDeSenha } from '../src/identidades/domain/senha.js';

@Controller('authorization/example')
class AuthorizationPersistenceTestController {
  constructor(
    private readonly authorizedTransactions: AuthorizedTenantTransactionExecutor,
  ) {}

  @Get('global')
  @RequireGlobalAccess()
  global(@Req() request: AuthorizationRequest) {
    return request.authorizationContext;
  }

  @Get('tenants/:empresaId/branches/:filialId')
  @RequireFilialAccess()
  filialRead(@Req() request: AuthorizationRequest) {
    return this.readPersistenceContext(request);
  }

  @Post('tenants/:empresaId/branches/:filialId')
  @RequireFilialAccess()
  filialWrite(@Req() request: AuthorizationRequest) {
    return this.readPersistenceContext(request);
  }

  @Get('tenants/:empresaId/branches')
  @RequireConsolidatedRead()
  consolidatedRead(@Req() request: AuthorizationRequest) {
    return this.readPersistenceContext(request);
  }

  @Post('tenants/:empresaId/branches')
  @RequireConsolidatedRead()
  consolidatedWrite(@Req() request: AuthorizationRequest) {
    return this.readPersistenceContext(request);
  }

  private async readPersistenceContext(request: AuthorizationRequest) {
    const context = request.authorizationContext as TenantAuthorizationContext;
    const [snapshot] = await this.authorizedTransactions.read(
      context,
      prismaTransactionOperation(
        (transaction) =>
          transaction.$queryRaw<
            Array<{
              empresa_id: string | null;
              filial_id: string | null;
              access: string | null;
              visible_filial_ids: string[];
              visible_usuario_ids: string[];
            }>
          >`
          SELECT
            NULLIF(current_setting('app.current_empresa_id', true), '') AS empresa_id,
            NULLIF(current_setting('app.current_filial_id', true), '') AS filial_id,
            NULLIF(current_setting('app.current_access', true), '') AS access,
            ARRAY(SELECT id::TEXT FROM public.filiais ORDER BY id) AS visible_filial_ids,
            ARRAY(SELECT id::TEXT FROM public.usuarios ORDER BY id) AS visible_usuario_ids
        `,
      ),
    );
    return {
      ...context,
      persistenceEmpresaId: snapshot?.empresa_id ?? null,
      persistenceFilialId: snapshot?.filial_id ?? null,
      persistenceAccess: snapshot?.access ?? null,
      visibleFilialIds: snapshot?.visible_filial_ids ?? [],
      visibleUsuarioIds: snapshot?.visible_usuario_ids ?? [],
    };
  }
}

const SENHA = 'senha-de-autorizacao';
let cnpjSequence = 0;

function cnpjDeTeste(): string {
  cnpjSequence += 1;
  return String(cnpjSequence).padStart(14, '0');
}

describe('autorização HTTP integrada a sessão, transação e RLS', () => {
  let app: NestFastifyApplication;
  let database: PrismaClient;
  let pool: Pool;
  let senhaHash: string;

  beforeAll(async () => {
    if (
      !process.env.TEST_DATABASE_URL ||
      !process.env.TEST_MIGRATION_DATABASE_URL
    ) {
      throw new Error('Banco descartável obrigatório.');
    }
    pool = new Pool({
      connectionString: process.env.TEST_MIGRATION_DATABASE_URL,
    });
    database = new PrismaClient({ adapter: new PrismaPg(pool) });
    senhaHash = await criarHashDeSenha(SENHA);
    const module = await Test.createTestingModule({
      imports: [DatabaseModule, AuthModule],
      controllers: [AuthorizationPersistenceTestController],
      providers: [
        ProfileGuard,
        GlobalContextGuard,
        EmpresaGuard,
        FilialGuard,
        ConsolidatedReadGuard,
        AuthorizedTenantTransactionExecutor,
        {
          provide: AuthorizationRepository,
          useClass: PrismaAuthorizationRepository,
        },
      ],
    })
      .overrideProvider(DatabaseConfig)
      .useValue({ url: process.env.TEST_DATABASE_URL })
      .compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
      { logger: false },
    );
    app
      .getHttpAdapter()
      .getInstance()
      .addHook('onRequest', async (request) => {
        const token = request.headers['x-test-session'];
        (
          request as FastifyRequest & { cookies: Record<string, string> }
        ).cookies = typeof token === 'string' ? { korus_session: token } : {};
      });
    await app.init();
  });

  beforeEach(async () => {
    await database.$executeRaw`TRUNCATE TABLE public.inspecoes_venda, public.estornos_venda, public.itens_pos_venda, public.operacoes_pos_venda, public.pagamentos_venda, public.aprovacoes_comerciais_venda, public.politicas_comerciais_venda, public.reservas_venda, public.politicas_reserva, public.custos_itens_venda, public.itens_venda_unidades, public.itens_venda, public.chaves_vendas, public.vendas, public.clientes, public.login_limites, public.login_admissoes, public.login_telemetria, public.ordens_servico_anexos, public.trocas_email, public.ordens_servico_pecas_conferencias, public.ordens_servico_pecas_estornos, public.ordens_servico_pecas_utilizadas, public.ordens_servico_decisoes, public.ordens_servico_links_decisao, public.caixa_fechamento_contagens, public.caixa_fechamentos, public.ordens_servico_eventos_financeiros, public.caixa_movimentos, public.chaves_caixa, public.caixas, public.importacoes_produtos, public.ordens_servico_identificadores, public.ordens_servico_checklist_itens, public.ordens_servico_custodia_terceiros, public.ordens_servico_custodia_eventos, public.ordens_servico_proposta_itens, public.ordens_servico_propostas, public.ordens_servico_recibo_eventos, public.chaves_os, public.ordens_servico, public.reconciliacoes_estoque, public.chaves_estoque, public.movimentos_locais, public.saldos_locais, public.locais_estoque, public.recuperacoes_senha, public.convites_administrador, public.convite_limites, public.eventos_auditoria, public.eventos_autenticacao, public.sessoes, public.usuario_filial_historico, public.usuario_credenciais, public.usuarios, public.identificadores_imei, public.unidades_fisicas, public.movimentos_estoque, public.saldos_estoque, public.produtos, public.filiais, public.categorias, public.empresas_modulos, public.empresas_configuracoes_modulares, public.empresas`;
  });

  afterAll(async () => {
    await app?.close();
    await database?.$disconnect();
    await pool?.end();
  });

  async function criarUsuario(perfil: UsuarioPerfil) {
    return database.$transaction(async (transaction) => {
      let empresaId: string | null = null;
      let filialId: string | null = null;
      let outraFilialId: string | null = null;
      if (perfil !== 'SUPER_ADMIN') {
        const empresa = await transaction.empresa.create({
          data: { ...cadastroPersistidoParaTeste() },
        });
        empresaId = empresa.id;
        const filial = await transaction.filial.create({
          data: {
            empresaId,
            nome: 'Centro',
            cnpj: cnpjDeTeste(),
            endereco: 'Rua teste',
            contato: 'teste',
          },
        });
        const outraFilial = await transaction.filial.create({
          data: {
            empresaId,
            nome: 'Outra',
            cnpj: cnpjDeTeste(),
            endereco: 'Rua teste',
            contato: 'teste',
          },
        });
        filialId = filial.id;
        outraFilialId = outraFilial.id;
      }
      const usuario = await transaction.usuario.create({
        data: {
          email: `${randomBytes(8).toString('hex')}@korus.test`,
          nome: 'Teste',
          perfil,
          estado: 'ATIVA',
          habilitada: true,
          empresaId,
          filialId: perfil === 'OPERACIONAL' ? filialId : null,
          credencial: { create: { senhaHash } },
        },
      });
      return { ...usuario, filialTesteId: filialId, outraFilialId };
    });
  }

  async function session(perfil: UsuarioPerfil) {
    const usuario = await criarUsuario(perfil);
    const result = await app.get(AuthService).login(usuario.email, SENHA, '127.0.0.1');
    return {
      usuario,
      token: result.token,
      headers: { 'x-test-session': result.token },
    };
  }

  it('propaga o tenant autorizado da sessão até a transação RLS', async () => {
    const { usuario, headers } = await session('ADMINISTRADOR');
    const response = await app.inject({
      method: 'GET',
      url: `/authorization/example/tenants/${usuario.empresaId}/branches/${usuario.filialTesteId}`,
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      empresaId: usuario.empresaId,
      filialId: usuario.filialTesteId,
      persistenceEmpresaId: usuario.empresaId,
      persistenceFilialId: usuario.filialTesteId,
      persistenceAccess: 'READ_WRITE',
      visibleFilialIds: [usuario.filialTesteId],
      visibleUsuarioIds: [],
      state: { usuario: 'ATIVA', empresa: 'ATIVA', filial: 'ATIVA' },
    });
  });

  it('nega a sessão anteriormente válida após desativar o usuário', async () => {
    const { usuario, headers } = await session('ADMINISTRADOR');
    const url = `/authorization/example/tenants/${usuario.empresaId}/branches/${usuario.filialTesteId}`;
    const acessoInicial = await app.inject({ method: 'GET', url, headers });
    expect(acessoInicial.statusCode).toBe(200);

    await database.usuario.update({
      where: { id: usuario.id },
      data: { habilitada: false },
    });

    const acessoComMesmaSessao = await app.inject({
      method: 'GET',
      url,
      headers,
    });
    expect(acessoComMesmaSessao.statusCode).toBe(401);

    await expect(
      app.get(AuthorizedTenantTransactionExecutor).read(
        acessoInicial.json() as FilialAuthorizationContext,
        prismaTransactionOperation((transaction) =>
          transaction.filial.update({
            where: { id: usuario.filialTesteId! },
            data: { contato: 'alteração indevida' },
          }),
        ),
      ),
    ).rejects.toThrow('O contexto de autorização não é mais válido.');
    expect(
      (
        await database.filial.findUniqueOrThrow({
          where: { id: usuario.filialTesteId! },
        })
      ).contato,
    ).toBe('teste');
  });

  it('nega o operacional quando a própria filial se torna inativa', async () => {
    const { usuario, headers } = await session('OPERACIONAL');
    const url = `/authorization/example/tenants/${usuario.empresaId}/branches/${usuario.filialTesteId}`;
    const acessoInicial = await app.inject({ method: 'GET', url, headers });
    expect(acessoInicial.statusCode).toBe(200);

    await database.filial.update({
      where: { id: usuario.filialTesteId! },
      data: { ativa: false },
    });

    const acessoComMesmaSessao = await app.inject({
      method: 'GET',
      url,
      headers,
    });
    expect(acessoComMesmaSessao.statusCode).toBe(401);

    await expect(
      app.get(AuthorizedTenantTransactionExecutor).read(
        acessoInicial.json() as FilialAuthorizationContext,
        prismaTransactionOperation((transaction) =>
          transaction.filial.update({
            where: { id: usuario.filialTesteId! },
            data: { contato: 'alteração indevida' },
          }),
        ),
      ),
    ).rejects.toThrow('O contexto de autorização não é mais válido.');
    expect(
      (
        await database.filial.findUniqueOrThrow({
          where: { id: usuario.filialTesteId! },
        })
      ).contato,
    ).toBe('teste');
  });

  it('rejeita tenant alheio, filial alheia ou inativa e mantém operacional na filial fixa', async () => {
    const admin = await session('ADMINISTRADOR');
    const outraEmpresa = await criarUsuario('ADMINISTRADOR');
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/authorization/example/tenants/${outraEmpresa.empresaId}/branches/${outraEmpresa.filialTesteId}`,
          headers: admin.headers,
        })
      ).statusCode,
    ).toBe(403);
    await database.filial.update({
      where: { id: admin.usuario.outraFilialId! },
      data: { ativa: false },
    });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/authorization/example/tenants/${admin.usuario.empresaId}/branches/${admin.usuario.outraFilialId}`,
          headers: admin.headers,
        })
      ).statusCode,
    ).toBe(403);

    const operacional = await session('OPERACIONAL');
    const outroOperacional = await database.usuario.create({
      data: {
        email: `${randomBytes(8).toString('hex')}@korus.test`,
        nome: 'Outra filial',
        perfil: 'OPERACIONAL',
        estado: 'ATIVA',
        habilitada: true,
        empresaId: operacional.usuario.empresaId,
        filialId: operacional.usuario.outraFilialId,
      },
    });
    const ownBranch = await app.inject({
      method: 'GET',
      url: `/authorization/example/tenants/${operacional.usuario.empresaId}/branches/${operacional.usuario.filialTesteId}`,
      headers: operacional.headers,
    });
    expect(ownBranch.statusCode).toBe(200);
    expect(ownBranch.json()).toMatchObject({
      visibleFilialIds: [operacional.usuario.filialTesteId],
      visibleUsuarioIds: [operacional.usuario.id],
    });
    expect(ownBranch.body).not.toContain(operacional.usuario.outraFilialId!);
    expect(ownBranch.body).not.toContain(outroOperacional.id);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/authorization/example/tenants/${operacional.usuario.empresaId}/branches/${operacional.usuario.outraFilialId}`,
          headers: operacional.headers,
        })
      ).statusCode,
    ).toBe(403);
  });

  it('revalida bloqueios e não concede escopo operacional ao Super Admin', async () => {
    const admin = await session('ADMINISTRADOR');
    const adminUrl = `/authorization/example/tenants/${admin.usuario.empresaId}/branches/${admin.usuario.filialTesteId}`;
    const contextoAntesDoBloqueio = await app.inject({
      method: 'GET',
      url: adminUrl,
      headers: admin.headers,
    });
    expect(contextoAntesDoBloqueio.statusCode).toBe(200);
    await database.usuario.update({
      where: { id: admin.usuario.id },
      data: { estado: 'BLOQUEADA' },
    });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: adminUrl,
          headers: admin.headers,
        })
      ).statusCode,
    ).toBe(401);
    await expect(
      app.get(AuthorizedTenantTransactionExecutor).read(
        contextoAntesDoBloqueio.json() as FilialAuthorizationContext,
        prismaTransactionOperation((transaction) =>
          transaction.filial.findMany(),
        ),
      ),
    ).rejects.toThrow('O contexto de autorização não é mais válido.');
    const linhasComContextoObsoleto = await app
      .get(PrismaService)
      .executeTransaction(async (transaction) => {
        await transaction.$queryRaw`
          SELECT
            set_config('app.current_usuario_id', ${admin.usuario.id}, true),
            set_config('app.current_perfil', 'ADMINISTRADOR', true),
            set_config('app.current_empresa_id', ${admin.usuario.empresaId}, true),
            set_config('app.current_filial_id', ${admin.usuario.filialTesteId}, true),
            set_config('app.current_access', 'READ_WRITE', true)
        `;
        const [empresas, filiais, credenciais] = await Promise.all([
          transaction.empresa.findMany(),
          transaction.filial.findMany(),
          transaction.usuarioCredencial.findMany(),
        ]);
        return { empresas, filiais, credenciais };
      });
    expect(linhasComContextoObsoleto).toEqual({
      empresas: [],
      filiais: [],
      credenciais: [],
    });

    const empresaBloqueada = await session('ADMINISTRADOR');
    const empresaUrl = `/authorization/example/tenants/${empresaBloqueada.usuario.empresaId}/branches/${empresaBloqueada.usuario.filialTesteId}`;
    const contextoAntesDoBloqueioDaEmpresa = await app.inject({
      method: 'GET',
      url: empresaUrl,
      headers: empresaBloqueada.headers,
    });
    expect(contextoAntesDoBloqueioDaEmpresa.statusCode).toBe(200);
    await database.empresa.update({
      where: { id: empresaBloqueada.usuario.empresaId! },
      data: { status: 'BLOQUEADA' },
    });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: empresaUrl,
          headers: empresaBloqueada.headers,
        })
      ).statusCode,
    ).toBe(401);
    await expect(
      app.get(AuthorizedTenantTransactionExecutor).read(
        contextoAntesDoBloqueioDaEmpresa.json() as FilialAuthorizationContext,
        prismaTransactionOperation((transaction) =>
          transaction.filial.findMany(),
        ),
      ),
    ).rejects.toThrow('O contexto de autorização não é mais válido.');

    const superAdmin = await session('SUPER_ADMIN');
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/authorization/example/tenants/${admin.usuario.empresaId}/branches/${admin.usuario.filialTesteId}`,
          headers: superAdmin.headers,
        })
      ).statusCode,
    ).toBe(403);
  });

  it('permite leitura consolidada, mas rejeita escrita consolidada e requisição sem sessão', async () => {
    const admin = await session('ADMINISTRADOR');
    const url = `/authorization/example/tenants/${admin.usuario.empresaId}/branches`;
    const read = await app.inject({
      method: 'GET',
      url,
      headers: admin.headers,
    });
    expect(read.statusCode).toBe(200);
    expect(read.json()).toMatchObject({
      scope: 'CONSOLIDATED',
      access: 'READ_ONLY',
      persistenceEmpresaId: admin.usuario.empresaId,
      persistenceFilialId: null,
      persistenceAccess: 'READ_ONLY',
      activeFilialIds: [
        admin.usuario.filialTesteId,
        admin.usuario.outraFilialId,
      ].sort((left, right) => left!.localeCompare(right!)),
      visibleFilialIds: [
        admin.usuario.filialTesteId,
        admin.usuario.outraFilialId,
      ].sort((left, right) => left!.localeCompare(right!)),
      visibleUsuarioIds: [admin.usuario.id],
      state: {
        usuario: 'ATIVA',
        empresa: 'ATIVA',
        filial: 'SOMENTE_ATIVAS',
      },
    });
    expect(
      (await app.inject({ method: 'POST', url, headers: admin.headers }))
        .statusCode,
    ).toBe(403);
    expect((await app.inject({ method: 'GET', url })).statusCode).toBe(401);

    const context = read.json() as ConsolidatedAuthorizationContext;
    await expect(
      app.get(AuthorizedTenantTransactionExecutor).read(
        context,
        prismaTransactionOperation((transaction) =>
          transaction.filial.update({
            where: { id: admin.usuario.filialTesteId! },
            data: { ativa: false },
          }),
        ),
      ),
    ).rejects.toThrow();
    expect(
      (
        await database.filial.findUniqueOrThrow({
          where: { id: admin.usuario.filialTesteId! },
        })
      ).ativa,
    ).toBe(true);
  });
});
