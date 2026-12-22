import { prepararSemEntregaConcorrente } from './persistence-lifecycle.js';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  PrismaClient,
  type UsuarioPerfil,
} from '../src/generated/prisma/client.js';
import { AppModule } from '../src/app.module.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import { AuthConfig } from '../src/auth/auth.config.js';
import { configureAuthHttp } from '../src/auth/auth-http.js';
import { criarHashDeSenha } from '../src/identidades/domain/senha.js';
import { GlobalTransactionExecutor } from '../src/database/transaction-executors.js';
import { prismaTransactionOperation } from '../src/database/prisma-transaction-executors.js';
import { cadastroPersistidoParaTeste } from './empresa-cadastro.fixture.js';
import { CriarEmpresaService } from '../src/empresas/application/criar-empresa.service.js';
import { AdministrarContasService } from '../src/empresas/application/administrar-contas.service.js';
import type { GlobalAuthorizationContext } from '../src/authorization/authorization-context.js';

const origin = 'http://localhost:3000';
const cadastro = {
  razaoSocial: 'Korus Teste Ltda',
  nomeFantasia: 'Loja Centro',
  cnpj: '11222333000181',
  primeiraFilial: {
    nome: 'Matriz',
    cnpj: '11222333000181',
    endereco: 'Rua privada da filial',
    contato: 'contato-privado@test',
  },
};
const campos = [
  'cnpj',
  'createdAt',
  'id',
  'nomeFantasia',
  'razaoSocial',
  'segmento',
  'status',
  'updatedAt',
];

describe('APIs administrativas de empresas em PostgreSQL real', () => {
  let app: NestFastifyApplication;
  let database: PrismaClient;
  let pool: Pool;
  let runtimePool: Pool;
  let senhaHash: string;
  beforeAll(async () => {
    if (
      !process.env.TEST_DATABASE_URL ||
      !process.env.TEST_MIGRATION_DATABASE_URL
    )
      throw new Error('Banco descartável obrigatório.');
    pool = new Pool({
      connectionString: process.env.TEST_MIGRATION_DATABASE_URL,
    });
    runtimePool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    database = new PrismaClient({ adapter: new PrismaPg(pool) });
    senhaHash = await criarHashDeSenha('senha-de-teste');
    const config = new AuthConfig({ AUTH_TRUSTED_ORIGINS: origin });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DatabaseConfig)
      .useValue({ url: process.env.TEST_DATABASE_URL })
      .overrideProvider(AuthConfig)
      .useValue(config)
      .compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
      { logger: false },
    );
    await configureAuthHttp(app, config);
    await app.init();
  });
  beforeEach(async () => {
    await prepararSemEntregaConcorrente(app, async () => {
      await database.$executeRaw`TRUNCATE TABLE public.inspecoes_venda, public.estornos_venda, public.itens_pos_venda, public.operacoes_pos_venda, public.pagamentos_venda, public.aprovacoes_comerciais_venda, public.politicas_comerciais_venda, public.reservas_venda, public.politicas_reserva, public.custos_itens_venda, public.itens_venda_unidades, public.itens_venda, public.chaves_vendas, public.vendas, public.clientes, public.login_limites, public.login_admissoes, public.login_telemetria, public.ordens_servico_anexos, public.trocas_email, public.ordens_servico_pecas_conferencias, public.ordens_servico_pecas_estornos, public.ordens_servico_pecas_utilizadas, public.ordens_servico_decisoes, public.ordens_servico_links_decisao, public.caixa_fechamento_contagens, public.caixa_fechamentos, public.ordens_servico_eventos_financeiros, public.caixa_movimentos, public.chaves_caixa, public.caixas, public.importacoes_produtos, public.ordens_servico_identificadores, public.ordens_servico_checklist_itens, public.ordens_servico_custodia_terceiros, public.ordens_servico_custodia_eventos, public.ordens_servico_proposta_itens, public.ordens_servico_propostas, public.ordens_servico_recibo_eventos, public.chaves_os, public.ordens_servico, public.reconciliacoes_estoque, public.chaves_estoque, public.movimentos_locais, public.saldos_locais, public.locais_estoque, public.recuperacoes_senha, public.convites_administrador, public.convite_limites, public.eventos_auditoria, public.eventos_autenticacao, public.sessoes, public.usuario_filial_historico, public.usuario_credenciais, public.usuarios, public.identificadores_imei, public.unidades_fisicas, public.movimentos_estoque, public.saldos_estoque, public.produtos, public.filiais, public.categorias, public.empresas_modulos, public.empresas_configuracoes_modulares, public.empresas`;
    });
  });
  afterAll(async () => {
    await app?.close();
    await database?.$disconnect();
    await pool?.end();
    await runtimePool?.end();
  });

  async function session(perfil: UsuarioPerfil = 'SUPER_ADMIN') {
    const user = await database.$transaction(async (tx) => {
      let empresaId: string | null = null,
        filialId: string | null = null;
      if (perfil !== 'SUPER_ADMIN') {
        const empresa = await tx.empresa.create({
          data: cadastroPersistidoParaTeste(),
        });
        empresaId = empresa.id;
        const filial = await tx.filial.create({
          data: {
            empresaId,
            nome: 'Outra empresa',
            cnpj: empresa.cnpj,
            endereco: 'Privado',
            contato: 'Privado',
          },
        });
        filialId = perfil === 'OPERACIONAL' ? filial.id : null;
      }
      return tx.usuario.create({
        data: {
          nome: 'Ator',
          email: `${randomUUID()}@test`,
          perfil,
          empresaId,
          filialId,
          estado: 'ATIVA',
          habilitada: true,
          credencial: { create: { senhaHash } },
        },
      });
    });
    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { origin },
      payload: { email: user.email, senha: 'senha-de-teste' },
    });
    expect(response.statusCode).toBe(200);
    const cookie = response.cookies.find((c) => c.name === 'korus_session');
    if (!cookie) throw new Error('Cookie de sessão obrigatório.');
    return {
      user,
      headers: { origin, cookie: `korus_session=${cookie.value}` },
    };
  }
  async function create(headers: Record<string, string>, payload = cadastro) {
    return app.inject({
      method: 'POST',
      url: '/super-admin/empresas',
      headers,
      payload: {
        ...payload,
        administrador: {
          nome: 'Admin Teste',
          email: `${randomUUID()}@empresa.test`,
        },
      },
    });
  }
  async function criarConta(
    empresaId: string,
    perfil: 'ADMINISTRADOR' | 'OPERACIONAL',
    estado: 'ATIVA' | 'BLOQUEADA' | 'DESATIVADA' = 'ATIVA',
    habilitada = estado === 'ATIVA',
    filialId: string | null = null,
  ) {
    return database.usuario.create({
      data: {
        nome: 'Conta de teste',
        email: `${randomUUID()}@test`,
        perfil,
        estado,
        habilitada,
        empresaId,
        filialId: perfil === 'OPERACIONAL' ? filialId : null,
        credencial: { create: { senhaHash } },
      },
    });
  }
  async function login(email: string) {
    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { origin },
      payload: { email, senha: 'senha-de-teste' },
    });
    return {
      response,
      token: response.cookies.find((cookie) => cookie.name === 'korus_session')
        ?.value,
    };
  }
  function validarSessao(token: string) {
    return app.inject({
      method: 'GET',
      url: '/auth/session',
      cookies: { korus_session: token },
    });
  }

  it('cria empresa, primeira filial e auditoria sem devolver cadastro de filial', async () => {
    const { user, headers } = await session();
    const response = await create(headers);
    expect(response.statusCode).toBe(201);
    expect(Object.keys(response.json()).sort()).toEqual([
      'administrador',
      ...campos,
    ]);
    const empresa = response.json();
    expect(
      await database.filial.findMany({ where: { empresaId: empresa.id } }),
    ).toEqual([expect.objectContaining({ cnpj: cadastro.cnpj, ativa: true })]);
    const event = await database.eventoAuditoria.findFirstOrThrow({
      where: { acao: 'CRIAR_EMPRESA' },
    });
    expect(event).toMatchObject({
      atorTipo: 'USUARIO',
      atorUsuarioId: user.id,
      entidadeId: empresa.id,
      empresaId: empresa.id,
      filialId: null,
      acao: 'CRIAR_EMPRESA',
      depois: { primeiraFilialCriada: true, cnpj: cadastro.cnpj },
    });
    expect(JSON.stringify(event)).not.toContain(
      cadastro.primeiraFilial.contato,
    );
  });

  it.each(['ADMINISTRADOR', 'OPERACIONAL'] as const)(
    'rejeita todas as operações para %s e sessões ausentes',
    async (perfil) => {
      const { headers } = await session(perfil);
      for (const method of ['GET', 'POST', 'PATCH'] as const) {
        const url =
          method === 'PATCH'
            ? `/super-admin/empresas/${randomUUID()}`
            : '/super-admin/empresas';
        const payload = method === 'GET' ? undefined : cadastro;
        expect(
          (await app.inject({ method, url, headers, payload })).statusCode,
        ).toBe(403);
        expect(
          (await app.inject({ method, url, headers: { origin }, payload }))
            .statusCode,
        ).toBe(401);
      }
      for (const url of [
        `/super-admin/empresas/${randomUUID()}/bloquear`,
        `/super-admin/usuarios/${randomUUID()}/bloquear`,
      ]) {
        expect(
          (await app.inject({ method: 'POST', url, headers })).statusCode,
        ).toBe(403);
      }
      expect(
        (
          await app.inject({
            method: 'GET',
            url: `/super-admin/empresas/${randomUUID()}`,
            headers,
          })
        ).statusCode,
      ).toBe(403);
      expect(
        await database.eventoAuditoria.count({
          where: { entidade: { not: 'LOCAL_ESTOQUE' } },
        }),
      ).toBe(0);
    },
  );

  it('aplica CSRF às novas mutações', async () => {
    const { headers } = await session();
    expect((await create({ cookie: headers.cookie })).statusCode).toBe(403);
    expect(await database.empresa.count()).toBe(0);
  });

  it('aceita primeira filial com CNPJ próprio da mesma raiz e rejeita outra raiz', async () => {
    const { headers } = await session();
    expect(
      (
        await create(headers, {
          ...cadastro,
          primeiraFilial: {
            ...cadastro.primeiraFilial,
            cnpj: '00000000E08G12',
          },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await create(headers, {
          ...cadastro,
          primeiraFilial: {
            ...cadastro.primeiraFilial,
            cnpj: '11222333000262',
          },
        })
      ).statusCode,
    ).toBe(201);
  });

  it('consulta e lista apenas campos administrativos com busca literal, status e paginação', async () => {
    const { headers } = await session();
    const empresa = (await create(headers)).json();
    await database.empresa.update({
      where: { id: empresa.id },
      data: { status: 'BLOQUEADA' },
    });
    const detail = await app.inject({
      url: `/super-admin/empresas/${empresa.id}`,
      headers,
    });
    expect(Object.keys(detail.json()).sort()).toEqual(campos);
    const result = await app.inject({
      url: '/super-admin/empresas?busca=loja&status=BLOQUEADA&limite=1&pagina=1',
      headers,
    });
    expect(result.json()).toEqual({
      itens: [detail.json()],
      total: 1,
      pagina: 1,
      limite: 1,
    });
    expect(
      (
        await app.inject({
          url: '/super-admin/empresas?pagina=2&limite=1',
          headers,
        })
      ).json(),
    ).toMatchObject({ itens: [], total: 1 });
    expect(
      (
        await app.inject({ url: '/super-admin/empresas?busca=%25', headers })
      ).json(),
    ).toMatchObject({ itens: [], total: 0 });
    expect(
      (
        await app.inject({
          url: '/super-admin/empresas?cnpj=11.222.333%2F0001-81',
          headers,
        })
      ).json(),
    ).toMatchObject({ total: 1 });
    expect(
      (
        await app.inject({
          url: `/super-admin/empresas/${randomUUID()}`,
          headers,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await app.inject({ url: '/super-admin/empresas/invalido', headers }))
        .statusCode,
    ).toBe(400);
  });

  it('rejeita mass assignment sem alterar cadastro ou auditoria', async () => {
    const { headers } = await session();
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/super-admin/empresas',
          headers,
          payload: { ...cadastro, empresa_id: randomUUID() },
        })
      ).statusCode,
    ).toBe(400);
    const empresa = (await create(headers)).json();
    for (const payload of [
      { status: 'BLOQUEADA' },
      { primeiraFilial: cadastro.primeiraFilial },
      { id: randomUUID() },
      { cnpj: 123 },
      {},
    ]) {
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: `/super-admin/empresas/${empresa.id}`,
            headers,
            payload,
          })
        ).statusCode,
      ).toBe(400);
    }
    expect(
      await database.eventoAuditoria.count({ where: { entidade: 'EMPRESA' } }),
    ).toBe(1);
  });

  it('edita nome e CNPJ da empresa com a unidade-matriz, preservando estado e autoria', async () => {
    const { user, headers } = await session();
    const empresa = (await create(headers)).json();
    const response = await app.inject({
      method: 'PATCH',
      url: `/super-admin/empresas/${empresa.id}`,
      headers,
      payload: { nomeFantasia: ' Novo nome ', cnpj: '00000000E08G12' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      nomeFantasia: 'Novo nome',
      razaoSocial: cadastro.razaoSocial,
      cnpj: '00000000E08G12',
      status: 'ATIVA',
    });
    expect((await database.filial.findFirstOrThrow()).cnpj).toBe(
      '00000000E08G12',
    );
    expect(
      await database.eventoAuditoria.findFirstOrThrow({
        where: { acao: 'EDITAR_EMPRESA' },
      }),
    ).toMatchObject({
      atorUsuarioId: user.id,
      antes: { cnpj: cadastro.cnpj, nomeFantasia: cadastro.nomeFantasia },
      depois: { cnpj: '00000000E08G12', nomeFantasia: 'Novo nome' },
    });
  });

  it('bloqueia e desbloqueia empresa, revoga sessões antigas e preserva estados de conta', async () => {
    const { user: ator, headers } = await session();
    const empresa = (await create(headers)).json();
    const filial = await database.filial.findFirstOrThrow({
      where: { empresaId: empresa.id },
    });
    const administrador = await criarConta(empresa.id, 'ADMINISTRADOR');
    const operacional = await criarConta(
      empresa.id,
      'OPERACIONAL',
      'ATIVA',
      true,
      filial.id,
    );
    const contaBloqueada = await criarConta(
      empresa.id,
      'ADMINISTRADOR',
      'BLOQUEADA',
      false,
    );
    const contaDesativada = await criarConta(
      empresa.id,
      'ADMINISTRADOR',
      'DESATIVADA',
      false,
    );
    const sessaoAdministrador = await login(administrador.email);
    const sessaoOperacional = await login(operacional.email);
    expect(sessaoAdministrador.response.statusCode).toBe(200);
    expect(sessaoOperacional.response.statusCode).toBe(200);
    const url = `/super-admin/empresas/${empresa.id}`;

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `${url}/bloquear`,
          headers,
          payload: { justificativa: 'Bloqueio administrativo' },
        })
      ).statusCode,
    ).toBe(201);
    expect(
      await database.sessao.count({
        where: {
          usuarioId: { in: [administrador.id, operacional.id] },
          revokedAt: { not: null },
        },
      }),
    ).toBe(2);
    expect((await validarSessao(sessaoAdministrador.token!)).statusCode).toBe(
      401,
    );
    expect((await login(administrador.email)).response.statusCode).toBe(401);

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `${url}/desbloquear`,
          headers,
          payload: { justificativa: 'Regularização' },
        })
      ).statusCode,
    ).toBe(201);
    expect((await validarSessao(sessaoOperacional.token!)).statusCode).toBe(
      401,
    );
    expect((await login(administrador.email)).response.statusCode).toBe(200);
    expect((await login(operacional.email)).response.statusCode).toBe(200);
    expect(
      await database.usuario.findMany({
        where: { id: { in: [contaBloqueada.id, contaDesativada.id] } },
        select: { id: true, estado: true, habilitada: true },
      }),
    ).toEqual(
      expect.arrayContaining([
        { id: contaBloqueada.id, estado: 'BLOQUEADA', habilitada: false },
        { id: contaDesativada.id, estado: 'DESATIVADA', habilitada: false },
      ]),
    );
    expect(
      await database.eventoAuditoria.findMany({
        where: {
          entidadeId: empresa.id,
          acao: { in: ['BLOQUEAR_EMPRESA', 'DESBLOQUEAR_EMPRESA'] },
        },
        orderBy: { ocorridoEm: 'asc' },
      }),
    ).toEqual([
      expect.objectContaining({
        atorUsuarioId: ator.id,
        acao: 'BLOQUEAR_EMPRESA',
        antes: { status: 'ATIVA' },
        depois: {
          status: 'BLOQUEADA',
          justificativa: 'Bloqueio administrativo',
        },
      }),
      expect.objectContaining({
        atorUsuarioId: ator.id,
        acao: 'DESBLOQUEAR_EMPRESA',
        antes: { status: 'BLOQUEADA' },
        depois: { status: 'ATIVA', justificativa: 'Regularização' },
      }),
    ]);
  });

  it.each([false, true])(
    'recusa autobloqueio sem revogar sessão ou auditar (UUID maiúsculo: %s)',
    async (maiusculo) => {
      const { user, headers } = await session();
      const id = maiusculo ? user.id.toUpperCase() : user.id;
      const response = await app.inject({
        method: 'POST',
        url: `/super-admin/usuarios/${id}/bloquear`,
        headers,
        payload: { justificativa: 'Autobloqueio não permitido' },
      });
      expect(response.statusCode).toBe(409);
      expect(response.json().code).toBe('CONFLICT');
      expect(
        (await database.usuario.findUniqueOrThrow({ where: { id: user.id } }))
          .estado,
      ).toBe('ATIVA');
      expect(
        await database.eventoAuditoria.count({
          where: { entidade: { not: 'LOCAL_ESTOQUE' } },
        }),
      ).toBe(0);
      expect(
        (await app.inject({ url: '/auth/session', headers })).statusCode,
      ).toBe(200);
    },
  );

  it('serializa bloqueios cruzados de Super Admins sem deadlock e com uma auditoria', async () => {
    const a = await session();
    const b = await session();
    const blocker = await pool.connect();
    await blocker.query('BEGIN');
    await blocker.query(
      'SELECT id FROM public.usuarios WHERE id = ANY($1::uuid[]) ORDER BY id FOR SHARE',
      [[a.user.id, b.user.id]],
    );
    const contas = app.get(AdministrarContasService);
    const contexto = (usuarioId: string): GlobalAuthorizationContext => ({
      scope: 'GLOBAL',
      perfil: 'SUPER_ADMIN',
      usuarioId,
      state: { usuario: 'ATIVA', empresa: null, filial: null },
    });
    // Exercise the real application/repository transactions after authentication.
    // The shared external locks let both old principal locks be acquired before
    // either target update; the fixed path instead waits before locking the actor.
    const responses = Promise.allSettled([
      contas.bloquear(contexto(a.user.id), b.user.id, {
        justificativa: 'Bloqueio concorrente A',
      }),
      contas.bloquear(contexto(b.user.id), a.user.id, {
        justificativa: 'Bloqueio concorrente B',
      }),
    ]);
    try {
      await vi.waitFor(
        async () => {
          const waiting = await runtimePool.query<{ n: number }>(
            `SELECT count(DISTINCT pid)::int AS n FROM pg_stat_activity
           WHERE usename = 'korus_runtime' AND wait_event_type = 'Lock'
             AND (query LIKE '%korus_admin_contexto%' OR query LIKE '%korus_admin_alterar_estado_conta%')`,
          );
          expect(waiting.rows[0].n).toBe(2);
        },
        { timeout: 5000, interval: 20 },
      );
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
    }
    const results = await responses;
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected');
    expect(rejected).toMatchObject({
      status: 'rejected',
      reason: { category: 'AUTHORIZATION' },
    });
    expect(
      await database.usuario.count({ where: { estado: 'BLOQUEADA' } }),
    ).toBe(1);
    expect(
      await database.eventoAuditoria.count({
        where: { acao: 'BLOQUEAR_CONTA' },
      }),
    ).toBe(1);
    const auditoria = await database.eventoAuditoria.findFirstOrThrow({
      where: { acao: 'BLOQUEAR_CONTA' },
    });
    expect(auditoria.atorUsuarioId).not.toBe(auditoria.entidadeId);
    const alvo = await database.usuario.findUniqueOrThrow({
      where: { id: auditoria.entidadeId },
    });
    expect(alvo.estado).toBe('BLOQUEADA');
    const cookieAlvo = alvo.id === a.user.id ? a.headers : b.headers;
    expect(
      (await app.inject({ url: '/auth/session', headers: cookieAlvo }))
        .statusCode,
    ).toBe(401);
  }, 15000);

  it('preserva lock compartilhado no ator ao bloquear conta com UUID menor', async () => {
    const { user, headers } = await session();
    const empresa = (await create(headers)).json();
    const conta = await criarConta(empresa.id, 'ADMINISTRADOR');
    const contaId = '00000000-0000-4000-8000-000000000001';
    await database.usuario.update({
      where: { id: conta.id },
      data: { id: contaId },
    });
    const blocker = await pool.connect();
    await blocker.query('BEGIN');
    await blocker.query(
      'SELECT id FROM public.usuarios WHERE id = $1 FOR SHARE',
      [user.id],
    );
    const contexto: GlobalAuthorizationContext = {
      scope: 'GLOBAL',
      perfil: 'SUPER_ADMIN',
      usuarioId: user.id,
      state: { usuario: 'ATIVA', empresa: null, filial: null },
    };
    let concluido = false;
    const bloqueio = app
      .get(AdministrarContasService)
      .bloquear(contexto, contaId, {
        justificativa: 'Lock compartilhado do ator',
      })
      .then((result) => {
        concluido = true;
        return result;
      });
    try {
      await vi.waitFor(() => expect(concluido).toBe(true), {
        timeout: 2000,
        interval: 20,
      });
      expect(await bloqueio).toMatchObject({ estado: 'BLOQUEADA' });
      expect(
        await database.eventoAuditoria.count({
          where: { entidadeId: contaId, acao: 'BLOQUEAR_CONTA' },
        }),
      ).toBe(1);
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
      await bloqueio;
    }
  });

  it('bloqueia conta, revoga a sessão e exige novo login após desbloqueio', async () => {
    const { user: ator, headers } = await session();
    const empresa = (await create(headers)).json();
    const conta = await criarConta(empresa.id, 'ADMINISTRADOR');
    const sessao = await login(conta.email);
    expect(sessao.response.statusCode).toBe(200);

    const endpoint = `/super-admin/usuarios/${conta.id}`;
    const bloqueio = await app.inject({
      method: 'POST',
      url: `${endpoint}/bloquear`,
      headers,
      payload: { justificativa: 'Revisão de acesso' },
    });
    expect(bloqueio.statusCode).toBe(201);
    expect(bloqueio.json()).toMatchObject({
      id: conta.id,
      estado: 'BLOQUEADA',
      habilitada: true,
    });
    expect((await validarSessao(sessao.token!)).statusCode).toBe(401);
    expect((await login(conta.email)).response.statusCode).toBe(401);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `${endpoint}/bloquear`,
          headers,
          payload: { justificativa: 'Repetição' },
        })
      ).statusCode,
    ).toBe(409);

    const desbloqueio = await app.inject({
      method: 'POST',
      url: `${endpoint}/desbloquear`,
      headers,
      payload: { justificativa: 'Liberação' },
    });
    expect(desbloqueio.statusCode).toBe(201);
    expect(desbloqueio.json()).toMatchObject({
      id: conta.id,
      estado: 'ATIVA',
      habilitada: true,
    });
    expect((await validarSessao(sessao.token!)).statusCode).toBe(401);
    const novaSessao = await login(conta.email);
    expect(novaSessao.response.statusCode).toBe(200);

    await pool.query(
      'REVOKE INSERT ON public.eventos_auditoria FROM korus_runtime',
    );
    try {
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `${endpoint}/bloquear`,
            headers,
            payload: { justificativa: 'Falha de auditoria' },
          })
        ).statusCode,
      ).toBe(500);
    } finally {
      await pool.query(
        'GRANT INSERT ON public.eventos_auditoria TO korus_runtime',
      );
    }
    expect(
      (await database.usuario.findUniqueOrThrow({ where: { id: conta.id } }))
        .estado,
    ).toBe('ATIVA');
    expect((await validarSessao(novaSessao.token!)).statusCode).toBe(200);
    expect(
      await database.eventoAuditoria.findMany({
        where: { entidadeId: conta.id },
        orderBy: { ocorridoEm: 'asc' },
      }),
    ).toEqual([
      expect.objectContaining({
        atorUsuarioId: ator.id,
        acao: 'BLOQUEAR_CONTA',
        entidade: 'USUARIO',
        antes: { estado: 'ATIVA', habilitada: true },
        depois: {
          estado: 'BLOQUEADA',
          habilitada: true,
          justificativa: 'Revisão de acesso',
        },
      }),
      expect.objectContaining({
        atorUsuarioId: ator.id,
        acao: 'DESBLOQUEAR_CONTA',
        entidade: 'USUARIO',
        antes: { estado: 'BLOQUEADA', habilitada: true },
        depois: {
          estado: 'ATIVA',
          habilitada: true,
          justificativa: 'Liberação',
        },
      }),
    ]);
  });

  it('rejeita justificativa ausente nas quatro operações sem alterar estado ou auditoria', async () => {
    const { headers } = await session();
    const empresa = (await create(headers)).json();
    const conta = await criarConta(empresa.id, 'ADMINISTRADOR');
    const before = await database.eventoAuditoria.count({
      where: { entidade: { not: 'LOCAL_ESTOQUE' } },
    });
    for (const url of [
      `/super-admin/empresas/${empresa.id}/bloquear`,
      `/super-admin/empresas/${empresa.id}/desbloquear`,
      `/super-admin/usuarios/${conta.id}/bloquear`,
      `/super-admin/usuarios/${conta.id}/desbloquear`,
    ]) {
      const response = await app.inject({
        method: 'POST',
        url,
        headers,
        payload: { justificativa: '  ' },
      });
      expect(response.statusCode).toBe(400);
    }
    expect(
      (await database.empresa.findUniqueOrThrow({ where: { id: empresa.id } }))
        .status,
    ).toBe('ATIVA');
    expect(
      (await database.usuario.findUniqueOrThrow({ where: { id: conta.id } }))
        .estado,
    ).toBe('ATIVA');
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(before);
  });

  it.each(['ADMINISTRADOR', 'OPERACIONAL'] as const)(
    'nega as quatro rotas de estado ao perfil %s',
    async (perfil) => {
      const { headers } = await session();
      const empresa = (await create(headers)).json();
      const conta = await criarConta(empresa.id, 'ADMINISTRADOR');
      const naoAutorizado = await session(perfil);
      for (const url of [
        `/super-admin/empresas/${empresa.id}/bloquear`,
        `/super-admin/empresas/${empresa.id}/desbloquear`,
        `/super-admin/usuarios/${conta.id}/bloquear`,
        `/super-admin/usuarios/${conta.id}/desbloquear`,
      ]) {
        const response = await app.inject({
          method: 'POST',
          url,
          headers: naoAutorizado.headers,
          payload: { justificativa: 'Tentativa não autorizada' },
        });
        expect(response.statusCode).toBe(403);
      }
      expect(
        (
          await database.empresa.findUniqueOrThrow({
            where: { id: empresa.id },
          })
        ).status,
      ).toBe('ATIVA');
      expect(
        (await database.usuario.findUniqueOrThrow({ where: { id: conta.id } }))
          .estado,
      ).toBe('ATIVA');
    },
  );

  it.each(['empresa', 'conta'] as const)(
    'serializa bloqueio de %s com login e validação de sessão em andamento',
    async (alvo) => {
      const { headers } = await session();
      const empresa = (await create(headers)).json();
      const conta = await criarConta(empresa.id, 'ADMINISTRADOR');
      const anterior = await login(conta.email);
      expect(anterior.response.statusCode).toBe(200);
      const client = await pool.connect();
      await client.query('BEGIN');
      await client.query(
        'SELECT id FROM public.usuarios WHERE id = $1 FOR UPDATE',
        [conta.id],
      );
      const url =
        alvo === 'empresa'
          ? `/super-admin/empresas/${empresa.id}/bloquear`
          : `/super-admin/usuarios/${conta.id}/bloquear`;
      const bloqueio = app.inject({
        method: 'POST',
        url,
        headers,
        payload: { justificativa: 'Bloqueio concorrente' },
      });
      const novoLogin = login(conta.email);
      const validacao = validarSessao(anterior.token!);
      try {
        await vi.waitFor(
          async () => {
            const waiting = await runtimePool.query<{ n: number }>(
              `SELECT count(DISTINCT pid)::int AS n FROM pg_stat_activity
             WHERE usename = 'korus_runtime' AND wait_event_type = 'Lock'
               AND (query LIKE '%korus_admin_alterar_%'
                 OR query LIKE '%korus_admin_contexto%'
                 OR query LIKE '%korus_auth_login%'
                 OR query LIKE '%korus_auth_validar%')`,
            );
            expect(waiting.rows[0].n).toBe(3);
          },
          { timeout: 5000, interval: 20 },
        );
      } finally {
        await client.query('COMMIT');
        client.release();
      }
      const [bloqueado, tentativaLogin, tentativaValidacao] = await Promise.all(
        [bloqueio, novoLogin, validacao],
      );
      expect(bloqueado.statusCode).toBe(201);
      expect([200, 401]).toContain(tentativaLogin.response.statusCode);
      expect([200, 401]).toContain(tentativaValidacao.statusCode);
      expect((await validarSessao(anterior.token!)).statusCode).toBe(401);
      if (tentativaLogin.token)
        expect((await validarSessao(tentativaLogin.token)).statusCode).toBe(
          401,
        );
      expect((await login(conta.email)).response.statusCode).toBe(401);
      expect(
        await database.sessao.count({
          where: { usuarioId: conta.id, revokedAt: null },
        }),
      ).toBe(0);
    },
  );

  it('preserva raiz quando existem filiais com CNPJ próprio', async () => {
    const { headers } = await session();
    const empresa = (await create(headers)).json();
    await database.filial.create({
      data: {
        ...cadastro.primeiraFilial,
        empresaId: empresa.id,
        cnpj: '11222333000262',
      },
    });
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/super-admin/empresas/${empresa.id}`,
          headers,
          payload: { cnpj: '00000000E08G12' },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/super-admin/empresas/${empresa.id}`,
          headers,
          payload: { cnpj: '11222333000343' },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await database.filial.findMany()).map((f) => f.cnpj).sort(),
    ).toEqual(['11222333000262', '11222333000343']);
  });

  it('rejeita duplicidade concorrente e não deixa empresa sem filial', async () => {
    const { headers } = await session();
    const results = await Promise.all([create(headers), create(headers)]);
    expect(results.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    expect(await database.empresa.count()).toBe(1);
    expect(await database.filial.count()).toBe(1);
    expect(
      await database.eventoAuditoria.count({ where: { entidade: 'EMPRESA' } }),
    ).toBe(1);
  });

  it.each([true, false])(
    'impede colisão cruzada entre os cadastros interno e administrativo (interno primeiro: %s)',
    async (internoPrimeiro) => {
      const { headers } = await session();
      const interno = app.get(CriarEmpresaService);
      const cadastroInterno = {
        ...cadastro,
        primeiraFilial: { ...cadastro.primeiraFilial, cnpj: '11222333000262' },
      };
      const cadastroAdministrativo = {
        ...cadastro,
        cnpj: '11222333000262',
        primeiraFilial: { ...cadastro.primeiraFilial, cnpj: '11222333000343' },
      };
      if (internoPrimeiro) {
        await interno.execute(cadastroInterno);
        expect((await create(headers, cadastroAdministrativo)).statusCode).toBe(
          409,
        );
      } else {
        expect((await create(headers, cadastroAdministrativo)).statusCode).toBe(
          201,
        );
        await expect(interno.execute(cadastroInterno)).rejects.toThrow();
      }
      expect(await database.empresa.count()).toBe(1);
      expect(await database.filial.count()).toBe(1);
      expect(
        await database.eventoAuditoria.count({
          where: { entidade: 'EMPRESA' },
        }),
      ).toBe(1);
    },
  );

  it('serializa cadastros interno e administrativo concorrentes com colisão cruzada', async () => {
    const { headers } = await session();
    const [interno, administrativo] = await Promise.allSettled([
      app.get(CriarEmpresaService).execute({
        ...cadastro,
        primeiraFilial: { ...cadastro.primeiraFilial, cnpj: '11222333000262' },
      }),
      create(headers, {
        ...cadastro,
        cnpj: '11222333000262',
        primeiraFilial: { ...cadastro.primeiraFilial, cnpj: '11222333000343' },
      }),
    ]);
    expect(administrativo.status).toBe('fulfilled');
    if (administrativo.status !== 'fulfilled') throw administrativo.reason;
    expect(administrativo.value.statusCode).toBe(
      interno.status === 'fulfilled' ? 409 : 201,
    );
    expect(await database.empresa.count()).toBe(1);
    expect(await database.filial.count()).toBe(1);
    expect(
      await database.eventoAuditoria.count({ where: { entidade: 'EMPRESA' } }),
    ).toBe(1);
  });

  it('falha real de auditoria reverte cadastro e edição conjunta de CNPJ', async () => {
    const { headers } = await session();
    const empresa = (await create(headers)).json();
    await pool.query(
      'REVOKE INSERT ON public.eventos_auditoria FROM korus_runtime',
    );
    try {
      expect(
        (
          await create(headers, {
            ...cadastro,
            cnpj: '00000000E08G12',
            primeiraFilial: {
              ...cadastro.primeiraFilial,
              cnpj: '00000000E08G12',
            },
          })
        ).statusCode,
      ).toBe(500);
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: `/super-admin/empresas/${empresa.id}`,
            headers,
            payload: { cnpj: '00000000E08G12' },
          })
        ).statusCode,
      ).toBe(500);
    } finally {
      await pool.query(
        'GRANT INSERT ON public.eventos_auditoria TO korus_runtime',
      );
    }
    expect(await database.empresa.count()).toBe(1);
    expect((await database.empresa.findFirstOrThrow()).cnpj).toBe(
      cadastro.cnpj,
    );
    expect((await database.filial.findFirstOrThrow()).cnpj).toBe(cadastro.cnpj);
    expect(
      await database.eventoAuditoria.count({ where: { entidade: 'EMPRESA' } }),
    ).toBe(1);
  });

  it('falha da primeira filial reverte empresa sem gerar auditoria órfã', async () => {
    const { headers } = await session();
    await pool.query(
      `CREATE FUNCTION public.issue34_rejeitar_filial() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha controlada'; END $$; CREATE TRIGGER issue34_rejeitar_filial BEFORE INSERT ON public.filiais FOR EACH ROW EXECUTE FUNCTION public.issue34_rejeitar_filial();`,
    );
    try {
      expect((await create(headers)).statusCode).toBe(500);
    } finally {
      await pool.query(
        'DROP TRIGGER issue34_rejeitar_filial ON public.filiais; DROP FUNCTION public.issue34_rejeitar_filial()',
      );
    }
    expect(await database.empresa.count()).toBe(0);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(0);
  });

  it('contexto administrativo não habilita leitura operacional nem persiste no pool', async () => {
    const { user, headers } = await session();
    await create(headers);
    const executor = app.get(GlobalTransactionExecutor);
    await executor.execute(
      prismaTransactionOperation(async (tx) => {
        await tx.$queryRaw`SELECT public.korus_admin_contexto(${user.id}::UUID)::TEXT`;
        expect(await tx.filial.findMany()).toEqual([]);
        expect(await tx.usuario.findMany()).toEqual([]);
      }),
    );
    await executor.execute(
      prismaTransactionOperation(async (tx) => {
        const [row] = await tx.$queryRaw<
          Array<{ access: string | null }>
        >`SELECT NULLIF(current_setting('app.current_access', true), '') AS access`;
        expect(row.access).toBeNull();
      }),
    );
    await expect(
      runtimePool.query(
        'SELECT public.korus_admin_listar_empresas(NULL, NULL, NULL, 1, 20)',
      ),
    ).rejects.toMatchObject({ code: 'K0403' });
  });

  it('migração bloqueia cadastro antigo sem dados reais e não fabrica valores', async () => {
    const { headers } = await session();
    await create(headers);
    const sql = readFileSync(
      new URL(
        '../prisma/migrations/20261007010000_empresas_cadastro_administrativo/migration.sql',
        import.meta.url,
      ),
      'utf8',
    );
    const precondition = sql.match(/DO \$\$[\s\S]*?END \$\$;/)?.[0];
    if (!precondition)
      throw new Error('Pré-condição obrigatória da migration ausente.');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'ALTER TABLE public.empresas ALTER COLUMN razao_social DROP NOT NULL',
      );
      await client.query('UPDATE public.empresas SET razao_social = NULL');
      await expect(client.query(precondition)).rejects.toThrow(
        'Preencha os dados cadastrais reais',
      );
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
    expect((await database.empresa.findFirstOrThrow()).razaoSocial).toBe(
      cadastro.razaoSocial,
    );
  });

  it.each([
    ['11222333000182', 'CNPJ empresarial existente inválido'],
    ['00000000E08G12', 'Raiz de CNPJ incompatível'],
  ])('migração rejeita backfill inconsistente: %s', async (cnpj, mensagem) => {
    const { headers } = await session();
    await create(headers);
    const sql = readFileSync(
      new URL(
        '../prisma/migrations/20261007010000_empresas_cadastro_administrativo/migration.sql',
        import.meta.url,
      ),
      'utf8',
    );
    const precondition = sql.match(/DO \$\$[\s\S]*?END \$\$;/)?.[0];
    if (!precondition) throw new Error('Pré-condição obrigatória ausente.');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('UPDATE public.empresas SET cnpj = $1', [cnpj]);
      await expect(client.query(precondition)).rejects.toThrow(mensagem);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
    expect((await database.empresa.findFirstOrThrow()).cnpj).toBe(
      cadastro.cnpj,
    );
  });

  it('migração rejeita coincidência com CNPJ de filial de outra empresa', async () => {
    const { headers } = await session();
    const empresaA = (
      await create(headers, {
        ...cadastro,
        primeiraFilial: { ...cadastro.primeiraFilial, cnpj: '11222333000262' },
      })
    ).json();
    const empresaB = (
      await create(headers, {
        ...cadastro,
        cnpj: '11222333000343',
        primeiraFilial: { ...cadastro.primeiraFilial, cnpj: '11222333000343' },
      })
    ).json();
    expect(empresaA.id).toBeDefined();
    const sql = readFileSync(
      new URL(
        '../prisma/migrations/20261007010000_empresas_cadastro_administrativo/migration.sql',
        import.meta.url,
      ),
      'utf8',
    );
    const precondition = sql.match(/DO \$\$[\s\S]*?END \$\$;/)?.[0];
    if (!precondition) throw new Error('Pré-condição obrigatória ausente.');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('UPDATE public.empresas SET cnpj = $1 WHERE id = $2', [
        '11222333000262',
        empresaB.id,
      ]);
      await expect(client.query(precondition)).rejects.toThrow(
        'CNPJ empresarial colide com filial de outra empresa',
      );
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
    expect(
      (await database.empresa.findUniqueOrThrow({ where: { id: empresaB.id } }))
        .cnpj,
    ).toBe('11222333000343');
  });
});
