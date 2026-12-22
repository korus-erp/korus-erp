import { prepararSemEntregaConcorrente } from './persistence-lifecycle.js';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { AppModule } from '../src/app.module.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import { AuthConfig } from '../src/auth/auth.config.js';
import { configureAuthHttp } from '../src/auth/auth-http.js';
import { criarHashDeSenha } from '../src/identidades/domain/senha.js';
import { AdministradoresRepository } from '../src/administradores/administradores.repository.js';
import { EntregarConvitesService } from '../src/administradores/entregar-convites.service.js';
import { ProcessarConvitesService } from '../src/administradores/processar-convites.service.js';
import { cadastroPersistidoParaTeste } from './empresa-cadastro.fixture.js';

const origin = 'http://localhost:3000';
const senha = 'senha-teste-ativacao123';
const cadastro = {
  razaoSocial: 'Empresa Teste',
  nomeFantasia: 'Loja Teste',
  cnpj: '11222333000181',
  primeiraFilial: {
    nome: 'Matriz',
    cnpj: '11222333000181',
    endereco: 'Rua Teste',
    contato: 'Contato',
  },
  administrador: { nome: 'Administrador', email: 'admin@empresa.test' },
};
const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');

describe('administradores e convites em PostgreSQL descartável', () => {
  let app: NestFastifyApplication;
  let database: PrismaClient;
  let pool: Pool;
  let runtime: Pool;
  let repository: AdministradoresRepository;
  let headers: Record<string, string>;
  let atorId: string;
  beforeAll(async () => {
    if (
      !process.env.TEST_DATABASE_URL ||
      !process.env.TEST_MIGRATION_DATABASE_URL
    )
      throw new Error('Banco descartável obrigatório.');
    pool = new Pool({
      connectionString: process.env.TEST_MIGRATION_DATABASE_URL,
    });
    runtime = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    database = new PrismaClient({ adapter: new PrismaPg(pool) });
    const config = new AuthConfig({ AUTH_TRUSTED_ORIGINS: origin });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      // Esta suíte controla leases/falhas manualmente; o ciclo automático tem suíte própria.
      .overrideProvider(ProcessarConvitesService)
      .useValue({ despertar() {} })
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
    repository = app.get(AdministradoresRepository);
  });
  beforeEach(async () => {
    await prepararSemEntregaConcorrente(app, async () => {
      await database.$executeRaw`TRUNCATE TABLE public.inspecoes_venda, public.estornos_venda, public.itens_pos_venda, public.operacoes_pos_venda, public.pagamentos_venda, public.aprovacoes_comerciais_venda, public.politicas_comerciais_venda, public.reservas_venda, public.politicas_reserva, public.custos_itens_venda, public.itens_venda_unidades, public.itens_venda, public.chaves_vendas, public.vendas, public.clientes, public.login_limites, public.login_admissoes, public.login_telemetria, public.ordens_servico_anexos, public.trocas_email, public.ordens_servico_pecas_conferencias, public.ordens_servico_pecas_estornos, public.ordens_servico_pecas_utilizadas, public.ordens_servico_decisoes, public.ordens_servico_links_decisao, public.caixa_fechamento_contagens, public.caixa_fechamentos, public.ordens_servico_eventos_financeiros, public.caixa_movimentos, public.chaves_caixa, public.caixas, public.importacoes_produtos, public.ordens_servico_identificadores, public.ordens_servico_checklist_itens, public.ordens_servico_custodia_terceiros, public.ordens_servico_custodia_eventos, public.ordens_servico_proposta_itens, public.ordens_servico_propostas, public.ordens_servico_recibo_eventos, public.chaves_os, public.ordens_servico, public.reconciliacoes_estoque, public.chaves_estoque, public.movimentos_locais, public.saldos_locais, public.locais_estoque, public.recuperacoes_senha, public.convites_administrador, public.convite_limites, public.eventos_auditoria, public.eventos_autenticacao, public.sessoes, public.usuario_filial_historico, public.usuario_credenciais, public.usuarios, public.identificadores_imei, public.unidades_fisicas, public.movimentos_estoque, public.saldos_estoque, public.produtos, public.filiais, public.categorias, public.empresas_modulos, public.empresas_configuracoes_modulares, public.empresas`;
    });
    const user = await database.usuario.create({
      data: {
        nome: 'Super Admin',
        email: 'super@korus.test',
        perfil: 'SUPER_ADMIN',
        estado: 'ATIVA',
        habilitada: true,
        credencial: { create: { senhaHash: await criarHashDeSenha(senha) } },
      },
    });
    atorId = user.id;
    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { origin },
      payload: { email: user.email, senha },
    });
    expect(response.statusCode).toBe(200);
    const cookie = response.cookies.find(
      (value) => value.name === 'korus_session',
    );
    if (!cookie) throw new Error('Sessão obrigatória.');
    headers = { origin, cookie: `korus_session=${cookie.value}` };
  });
  afterAll(async () => {
    await app?.close();
    await database?.$disconnect();
    await pool?.end();
    await runtime?.end();
  });

  async function onboarding() {
    const response = await app.inject({
      method: 'POST',
      url: '/super-admin/empresas',
      headers,
      payload: cadastro,
    });
    expect(response.statusCode).toBe(201);
    const user = await database.usuario.findUniqueOrThrow({
      where: { email: cadastro.administrador.email },
    });
    expect(response.json().administrador).toEqual({
      id: user.id,
      empresaId: user.empresaId,
      estado: 'PENDENTE_ATIVACAO',
    });
    return user;
  }
  function solicitar(id: string, requestHeaders = headers) {
    return app.inject({
      method: 'POST',
      url: `/super-admin/administradores/${id}/convite`,
      headers: requestHeaders,
    });
  }
  function listar(empresaId: string, query = '', requestHeaders = headers) {
    return app.inject({
      method: 'GET',
      url: `/super-admin/empresas/${empresaId}/administradores${query}`,
      headers: requestHeaders,
    });
  }
  function consultar(
    empresaId: string,
    usuarioId: string,
    requestHeaders = headers,
  ) {
    return app.inject({
      method: 'GET',
      url: `/super-admin/empresas/${empresaId}/administradores/${usuarioId}`,
      headers: requestHeaders,
    });
  }
  function consultarEstadoConvite(
    empresaId: string,
    usuarioId: string,
    requestHeaders = headers,
  ) {
    return app.inject({
      method: 'GET',
      url: `/super-admin/empresas/${empresaId}/administradores/${usuarioId}/convite`,
      headers: requestHeaders,
    });
  }
  function ativar(token: string, password = senha) {
    return app.inject({
      method: 'POST',
      url: '/auth/ativacao',
      headers: { origin },
      payload: { token, senha: password },
    });
  }
  async function convite() {
    const user = await onboarding();
    expect((await solicitar(user.id)).statusCode).toBe(202);
    let token = '';
    const gateway = {
      enviar: async (_email: string, link: string) => {
        token =
          new URLSearchParams(new URL(link).hash.slice(1)).get('token') ?? '';
      },
    };
    const worker = new EntregarConvitesService(
      repository,
      gateway,
      'http://localhost:3000/ativar',
    );
    expect(await worker.executar()).toBe('ENVIADO');
    expect(token).toHaveLength(43);
    return { user, token, worker };
  }

  it('cria empresa, filial e primeiro administrador atomicamente, sem convidar nem habilitar login', async () => {
    const user = await onboarding();
    expect(user).toMatchObject({
      perfil: 'ADMINISTRADOR',
      estado: 'PENDENTE_ATIVACAO',
      habilitada: false,
      filialId: null,
    });
    expect(
      await database.filial.count({ where: { empresaId: user.empresaId! } }),
    ).toBe(1);
    expect(
      await database.usuarioCredencial.count({ where: { usuarioId: user.id } }),
    ).toBe(0);
    expect(await database.conviteAdministrador.count()).toBe(0);
    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { origin },
      payload: { email: user.email, senha },
    });
    expect(response.statusCode).toBe(401);
    expect(
      await database.eventoAuditoria.findMany({
        where: { empresaId: user.empresaId },
      }),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          acao: 'CRIAR_ADMINISTRADOR',
          atorUsuarioId: atorId,
        }),
        expect.objectContaining({
          acao: 'CRIAR_EMPRESA',
          atorUsuarioId: atorId,
        }),
      ]),
    );
  });

  it.each([undefined, null])(
    'rejeita onboarding sem primeiro administrador (%j) sem criar registros',
    async (administrador) => {
      const response = await app.inject({
        method: 'POST',
        url: '/super-admin/empresas',
        headers,
        payload: { ...cadastro, administrador },
      });
      expect(response.statusCode).toBe(400);
      expect(await database.empresa.count()).toBe(0);
      expect(await database.filial.count()).toBe(0);
      expect(await database.usuario.count()).toBe(1);
      expect(
        await database.eventoAuditoria.count({
          where: { entidade: { not: 'LOCAL_ESTOQUE' } },
        }),
      ).toBe(0);
    },
  );

  it('reverte onboarding inteiro diante de e-mail global duplicado, inclusive Super Admin', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/super-admin/empresas',
      headers,
      payload: {
        ...cadastro,
        administrador: { nome: 'Duplicado', email: 'super@korus.test' },
      },
    });
    expect(response.statusCode).toBe(409);
    expect(await database.empresa.count()).toBe(0);
    expect(await database.filial.count()).toBe(0);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(0);
  });

  it('cria administrador adicional; concorrência de e-mail entre empresas tem um único vencedor', async () => {
    const first = await onboarding();
    const dados = cadastroPersistidoParaTeste();
    const second = await database.empresa.create({
      data: {
        ...dados,
        filiais: {
          create: {
            nome: 'Outra matriz',
            cnpj: dados.cnpj,
            endereco: 'Rua Teste',
            contato: 'Contato',
          },
        },
      },
    });
    const results = await Promise.all(
      [first.empresaId, second.id].map((empresaId) =>
        app.inject({
          method: 'POST',
          url: `/super-admin/empresas/${empresaId}/administradores`,
          headers,
          payload: { nome: 'Adicional', email: 'adicional@empresa.test' },
        }),
      ),
    );
    expect(results.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    expect(
      await database.usuario.count({
        where: { email: 'adicional@empresa.test' },
      }),
    ).toBe(1);
    expect(await database.conviteAdministrador.count()).toBe(0);
  });

  it('restringe as consultas ao Super Admin ativo e à sessão autenticada', async () => {
    const first = await onboarding();
    const empresaId = first.empresaId!;
    expect((await listar(empresaId, '', {})).statusCode).toBe(401);
    expect((await consultar(empresaId, first.id, {})).statusCode).toBe(401);
    expect(
      (await consultarEstadoConvite(empresaId, first.id, {})).statusCode,
    ).toBe(401);
    expect((await listar(empresaId)).statusCode).toBe(200);
    expect((await consultar(empresaId, first.id)).statusCode).toBe(200);

    const filial = await database.filial.findFirstOrThrow({
      where: { empresaId },
    });
    for (const perfil of ['ADMINISTRADOR', 'OPERACIONAL'] as const) {
      const user = await database.usuario.create({
        data: {
          nome: perfil,
          email: `${perfil.toLowerCase()}@empresa.test`,
          perfil,
          estado: 'ATIVA',
          habilitada: true,
          empresaId,
          filialId: perfil === 'OPERACIONAL' ? filial.id : null,
          credencial: { create: { senhaHash: await criarHashDeSenha(senha) } },
        },
      });
      const login = await app.inject({
        method: 'POST',
        url: '/auth/login',
        headers: { origin },
        payload: { email: user.email, senha },
      });
      expect(login.statusCode).toBe(200);
      const cookie = login.cookies.find(
        (item) => item.name === 'korus_session',
      );
      const requestHeaders = { cookie: `korus_session=${cookie?.value}` };
      expect((await listar(empresaId, '', requestHeaders)).statusCode).toBe(
        403,
      );
      expect(
        (await consultar(empresaId, first.id, requestHeaders)).statusCode,
      ).toBe(403);
      expect(
        (await consultarEstadoConvite(empresaId, first.id, requestHeaders))
          .statusCode,
      ).toBe(403);
    }

    await database.usuario.update({
      where: { id: atorId },
      data: { estado: 'BLOQUEADA', habilitada: false },
    });
    expect((await listar(empresaId)).statusCode).toBe(401);
    expect((await consultar(empresaId, first.id)).statusCode).toBe(401);
    expect((await consultarEstadoConvite(empresaId, first.id)).statusCode).toBe(
      401,
    );
  });

  it('projeta estado real do convite e habilita nova solicitação somente quando permitida', async () => {
    const first = await onboarding();
    const empresaId = first.empresaId!;
    const initial = await consultarEstadoConvite(empresaId, first.id);
    expect(initial.statusCode).toBe(200);
    expect(initial.json()).toEqual({ estado: null, podeSolicitar: true });
    expect(initial.body).not.toContain('token');
    expect((await solicitar(first.id)).statusCode).toBe(202);
    expect((await consultarEstadoConvite(empresaId, first.id)).json()).toEqual({
      estado: 'SOLICITADO',
      podeSolicitar: false,
    });
    const worker = new EntregarConvitesService(
      repository,
      { enviar: async () => {} },
      'http://localhost:3000/ativar',
    );
    expect(await worker.executar()).toBe('ENVIADO');
    expect((await consultarEstadoConvite(empresaId, first.id)).json()).toEqual({
      estado: 'ENVIADO',
      podeSolicitar: false,
    });
    await database.conviteAdministrador.update({
      where: { usuarioId: first.id },
      data: { expiraEm: new Date(Date.now() - 1_000) },
    });
    expect((await consultarEstadoConvite(empresaId, first.id)).json()).toEqual({
      estado: 'ENVIADO',
      podeSolicitar: true,
    });
    expect((await solicitar(first.id)).statusCode).toBe(202);
    expect((await consultarEstadoConvite(empresaId, first.id)).json()).toEqual({
      estado: 'SOLICITADO',
      podeSolicitar: false,
    });
    expect(
      (await consultarEstadoConvite(randomUUID(), first.id)).statusCode,
    ).toBe(404);
    expect(
      (await consultarEstadoConvite(empresaId, randomUUID())).statusCode,
    ).toBe(404);
  });

  it('filtra empresa e perfil no banco e retorna apenas a projeção administrativa', async () => {
    const first = await onboarding();
    const empresaId = first.empresaId!;
    const dados = cadastroPersistidoParaTeste();
    const second = await database.empresa.create({
      data: {
        ...dados,
        filiais: {
          create: {
            nome: 'Outra matriz',
            cnpj: dados.cnpj,
            endereco: 'Rua B',
            contato: 'Contato B',
          },
        },
      },
    });
    const other = await database.usuario.create({
      data: {
        nome: 'Outro admin',
        email: 'outro@empresa.test',
        perfil: 'ADMINISTRADOR',
        estado: 'BLOQUEADA',
        empresaId: second.id,
      },
    });
    const active = await database.usuario.create({
      data: {
        nome: 'Admin ativo',
        email: 'ativo@empresa.test',
        perfil: 'ADMINISTRADOR',
        estado: 'ATIVA',
        habilitada: true,
        empresaId,
        credencial: { create: { senhaHash: await criarHashDeSenha(senha) } },
      },
    });
    const disabled = await database.usuario.create({
      data: {
        nome: 'Admin desativado',
        email: 'desativado@empresa.test',
        perfil: 'ADMINISTRADOR',
        estado: 'DESATIVADA',
        empresaId,
      },
    });
    const filial = await database.filial.findFirstOrThrow({
      where: { empresaId },
    });
    const operational = await database.usuario.create({
      data: {
        nome: 'Operacional',
        email: 'operacional@empresa.test',
        perfil: 'OPERACIONAL',
        empresaId,
        filialId: filial.id,
      },
    });
    await database.conviteAdministrador.create({
      data: {
        usuarioId: first.id,
        tokenHash: 'a'.repeat(64),
        expiraEm: new Date(Date.now() + 60_000),
      },
    });

    const response = await listar(empresaId);
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body).toMatchObject({ total: 3, pagina: 1, limite: 20 });
    expect(body.itens.map((item: { id: string }) => item.id).sort()).toEqual(
      [first.id, active.id, disabled.id].sort(),
    );
    for (const item of body.itens) {
      expect(Object.keys(item).sort()).toEqual(
        [
          'id',
          'nome',
          'email',
          'empresaId',
          'estado',
          'habilitada',
          'createdAt',
          'updatedAt',
        ].sort(),
      );
      expect(item.empresaId).toBe(empresaId);
      expect(new Date(item.createdAt).toISOString()).toBe(item.createdAt);
    }
    expect(response.body).not.toContain('senhaHash');
    expect(response.body).not.toContain('tokenHash');
    expect(response.body).not.toContain('a'.repeat(64));
    expect((await listar(second.id)).json().itens).toMatchObject([
      { id: other.id, estado: 'BLOQUEADA' },
    ]);
    expect((await consultar(empresaId, first.id)).json()).toEqual(
      body.itens.find((item: { id: string }) => item.id === first.id),
    );
    expect((await consultar(empresaId, disabled.id)).json().estado).toBe(
      'DESATIVADA',
    );
    expect((await consultar(second.id, other.id)).json().estado).toBe(
      'BLOQUEADA',
    );
    for (const [companyId, userId] of [
      [empresaId, other.id],
      [second.id, first.id],
      [empresaId, operational.id],
      [empresaId, atorId],
      [empresaId, randomUUID()],
    ]) {
      expect((await consultar(companyId, userId)).statusCode).toBe(404);
    }
    expect((await listar(randomUUID())).statusCode).toBe(404);
  });

  it('pagina e ordena por criação e ID, inclusive empate e página vazia', async () => {
    const first = await onboarding();
    const empresaId = first.empresaId!;
    const timestamp = new Date('2026-10-14T12:00:00.000Z');
    const ids = Array.from({ length: 4 }, () => randomUUID());
    await database.usuario.update({
      where: { id: first.id },
      data: { createdAt: timestamp, updatedAt: timestamp },
    });
    await database.usuario.createMany({
      data: ids.map((id, index) => ({
        id,
        nome: `Admin ${index}`,
        email: `admin${index}@empresa.test`,
        perfil: 'ADMINISTRADOR' as const,
        empresaId,
        createdAt: timestamp,
        updatedAt: timestamp,
      })),
    });
    const ordered = [first.id, ...ids].sort().reverse();
    for (const [query, expected] of [
      ['?pagina=1&limite=2', ordered.slice(0, 2)],
      ['?pagina=2&limite=2', ordered.slice(2, 4)],
      ['?pagina=3&limite=2', ordered.slice(4)],
      ['?pagina=4&limite=2', []],
    ] as const) {
      const response = await listar(empresaId, query);
      expect(response.statusCode).toBe(200);
      expect(response.json().total).toBe(5);
      expect(
        response.json().itens.map((item: { id: string }) => item.id),
      ).toEqual(expected);
    }
    expect((await listar(empresaId)).json()).toMatchObject({
      total: 5,
      pagina: 1,
      limite: 20,
    });
    expect(
      (await listar(empresaId, '?pagina=1&limite=100')).json(),
    ).toMatchObject({ total: 5, limite: 100 });
    expect(
      (await listar(empresaId, '?pagina=100000&limite=100')).json(),
    ).toMatchObject({ itens: [], total: 5 });
    for (const query of [
      '?pagina=0',
      '?pagina=100001',
      '?pagina=-1',
      '?pagina=1.5',
      '?pagina=01',
      '?limite=0',
      '?limite=101',
      '?limite=NaN',
      '?perfil=ADMINISTRADOR',
      '?pagina=1&pagina=2',
    ]) {
      expect((await listar(empresaId, query)).statusCode).toBe(400);
    }
    expect((await consultar('inválido', first.id)).statusCode).toBe(400);
    expect((await consultar(empresaId, 'inválido')).statusCode).toBe(400);
  });

  it('autoriza somente Super Admin, exige sessão/Origin e rejeita campos de escalonamento', async () => {
    const user = await onboarding();
    expect((await solicitar(user.id, { origin })).statusCode).toBe(401);
    expect(
      (await solicitar(user.id, { cookie: headers.cookie })).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/super-admin/empresas/${user.empresaId}/administradores`,
          headers,
          payload: {
            nome: 'Outro',
            email: 'outro@empresa.test',
            perfil: 'SUPER_ADMIN',
          },
        })
      ).statusCode,
    ).toBe(400);
    const active = await database.usuario.create({
      data: {
        nome: 'Tenant',
        email: 'tenant@empresa.test',
        perfil: 'ADMINISTRADOR',
        estado: 'ATIVA',
        habilitada: true,
        empresaId: user.empresaId,
        credencial: { create: { senhaHash: await criarHashDeSenha(senha) } },
      },
    });
    const login = await app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { origin },
      payload: { email: active.email, senha },
    });
    const cookie = login.cookies.find(
      (value) => value.name === 'korus_session',
    );
    expect(
      (
        await solicitar(user.id, {
          origin,
          cookie: `korus_session=${cookie?.value}`,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/super-admin/empresas/${randomUUID()}/administradores`,
          headers,
          payload: { nome: 'Outro', email: 'outro@empresa.test' },
        })
      ).statusCode,
    ).toBe(404);
  });

  it('valida convite antes da senha sem consumi-lo e rejeita o mesmo link após ativação', async () => {
    const { user, token } = await convite();
    const validar = (value = token, requestHeaders = { origin }) =>
      app.inject({
        method: 'POST',
        url: '/auth/ativacao/validar',
        headers: requestHeaders,
        payload: { token: value },
      });
    const before = await database.conviteAdministrador.findUniqueOrThrow({
      where: { usuarioId: user.id },
    });
    const auditCount = await database.eventoAuditoria.count({
      where: { entidade: { not: 'LOCAL_ESTOQUE' } },
    });
    const response = await validar();
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({ estado: 'VALIDO' });
    expect(
      await database.conviteAdministrador.findUniqueOrThrow({
        where: { usuarioId: user.id },
      }),
    ).toEqual(before);
    expect(
      await database.usuarioCredencial.count({ where: { usuarioId: user.id } }),
    ).toBe(0);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(auditCount);
    expect(
      (await validar(token, { origin: 'https://malicioso.test' })).statusCode,
    ).toBe(403);
    expect(
      (await validar(randomBytes(32).toString('base64url'))).statusCode,
    ).toBe(400);
    await database.empresa.update({
      where: { id: user.empresaId! },
      data: { status: 'BLOQUEADA' },
    });
    expect((await validar()).statusCode).toBe(400);
    await database.empresa.update({
      where: { id: user.empresaId! },
      data: { status: 'ATIVA' },
    });
    expect((await ativar(token)).statusCode).toBe(200);
    const consumed = await validar();
    expect(consumed.statusCode).toBe(400);
    expect(consumed.body).not.toContain(token);
  });
  it('recusa consulta de convite expirado e não altera cadastro ou credencial', async () => {
    const { user, token } = await convite();
    await database.conviteAdministrador.update({
      where: { usuarioId: user.id },
      data: { expiraEm: new Date(0) },
    });
    const response = await app.inject({
      method: 'POST',
      url: '/auth/ativacao/validar',
      headers: { origin },
      payload: { token },
    });
    expect(response.statusCode).toBe(400);
    expect(
      (await database.usuario.findUniqueOrThrow({ where: { id: user.id } }))
        .estado,
    ).toBe('PENDENTE_ATIVACAO');
    expect(
      await database.usuarioCredencial.count({ where: { usuarioId: user.id } }),
    ).toBe(0);
  });
  it('limita consultas por IP sem consumir a janela de tentativas de ativação', async () => {
    const { token } = await convite();
    for (let i = 0; i < 5; i++) {
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/auth/ativacao/validar',
            headers: { origin },
            payload: { token },
          })
        ).statusCode,
      ).toBe(200);
    }
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/auth/ativacao/validar',
          headers: { origin },
          payload: { token },
        })
      ).statusCode,
    ).toBe(429);
    expect((await ativar(token)).statusCode).toBe(200);
  });
  it('exige senha de 8–36 caracteres com letras e números e permite login com a senha mínima', async () => {
    const { user, token } = await convite();
    for (const invalid of ['abcdefgh', '12345678', 'a'.repeat(36) + '1']) {
      expect((await ativar(token, invalid)).statusCode).toBe(400);
    }
    expect(
      await database.usuarioCredencial.count({ where: { usuarioId: user.id } }),
    ).toBe(0);
    expect((await ativar(token, 'abcdefg1')).statusCode).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/auth/login',
          headers: { origin },
          payload: { email: user.email, senha: 'abcdefg1' },
        })
      ).statusCode,
    ).toBe(200);
  });
  it('persiste somente hash; ativa uma vez e permite login posterior sem criar sessão na ativação', async () => {
    const { user, token } = await convite();
    const saved = await database.conviteAdministrador.findUniqueOrThrow({
      where: { usuarioId: user.id },
    });
    expect(saved.tokenHash).toBe(hash(token));
    expect(saved.estado).toBe('ENVIADO');
    expect(saved.enviadoEm).not.toBeNull();
    expect(
      saved.expiraEm!.getTime() - saved.enviadoEm!.getTime(),
    ).toBeGreaterThan(86_390_000);
    expect((await ativar(token)).statusCode).toBe(200);
    expect(await database.sessao.count({ where: { usuarioId: user.id } })).toBe(
      0,
    );
    expect((await ativar(token)).statusCode).toBe(400);
    const login = await app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { origin },
      payload: { email: user.email, senha },
    });
    expect(login.statusCode).toBe(200);
    const audit = JSON.stringify(
      await database.eventoAuditoria.findMany({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    );
    expect(audit).not.toContain(token);
    expect(audit).not.toContain(saved.tokenHash);
    expect(audit).not.toContain(senha);
    expect(audit).not.toContain('scrypt$');
  });

  it('recusa convite expirado, senha fora dos limites e token desconhecido', async () => {
    const { user, token } = await convite();
    expect((await ativar(token, 'curta')).statusCode).toBe(400);
    expect((await ativar(token, 'a'.repeat(129))).statusCode).toBe(400);
    expect(
      (await ativar(randomBytes(32).toString('base64url'))).statusCode,
    ).toBe(400);
    await database.conviteAdministrador.update({
      where: { usuarioId: user.id },
      data: { expiraEm: new Date(0) },
    });
    expect((await ativar(token)).statusCode).toBe(400);
    expect(
      await database.usuarioCredencial.count({ where: { usuarioId: user.id } }),
    ).toBe(0);
  });

  it('serializa ativação concorrente e preserva a primeira senha', async () => {
    const { user, token } = await convite();
    const responses = await Promise.all([
      ativar(token),
      ativar(token, 'outra-senha-teste123'),
    ]);
    expect(responses.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual([
      200, 400,
    ]);
    expect(
      await database.usuarioCredencial.count({ where: { usuarioId: user.id } }),
    ).toBe(1);
    expect(
      await database.eventoAuditoria.count({
        where: { acao: 'ATIVAR_ADMINISTRADOR' },
      }),
    ).toBe(1);
  });

  it('persiste limite de cinco tentativas por minuto entre instâncias/concorrência', async () => {
    const responses = await Promise.all(
      Array.from({ length: 8 }, () => ativar('invalido')),
    );
    expect(responses.filter((r) => r.statusCode === 400)).toHaveLength(5);
    expect(responses.filter((r) => r.statusCode === 429)).toHaveLength(3);
    await database.conviteLimite.updateMany({ data: { inicio: new Date(0) } });
    expect((await ativar('invalido')).statusCode).toBe(400);
  });

  it('solicitações repetidas são idempotentes e não rotacionam token válido', async () => {
    const { user, token } = await convite();
    expect((await solicitar(user.id)).statusCode).toBe(202);
    expect(
      await database.eventoAuditoria.count({
        where: { acao: 'SOLICITAR_CONVITE' },
      }),
    ).toBe(1);
    expect(
      (
        await database.conviteAdministrador.findUniqueOrThrow({
          where: { usuarioId: user.id },
        })
      ).tokenHash,
    ).toBe(hash(token));
  });

  it('falha SMTP mantém envio recuperável; retry rotaciona hash e confirma somente depois do aceite', async () => {
    const user = await onboarding();
    await solicitar(user.id);
    const failing = new EntregarConvitesService(
      repository,
      {
        enviar: async () => {
          throw new Error('falha do provedor com segredo');
        },
      },
      'http://localhost:3000/ativar',
    );
    expect(await failing.executar()).toBe('PENDENTE');
    const before = await database.conviteAdministrador.findUniqueOrThrow({
      where: { usuarioId: user.id },
    });
    expect(before).toMatchObject({
      estado: 'SOLICITADO',
      enviadoEm: null,
      tentativas: 1,
    });
    expect(await failing.executar()).toBe('VAZIO');
    await database.conviteAdministrador.update({
      where: { usuarioId: user.id },
      data: { proximaTentativaEm: new Date(0) },
    });
    const worker = new EntregarConvitesService(
      repository,
      {
        enviar: async () => {
          expect(
            (
              await database.conviteAdministrador.findUniqueOrThrow({
                where: { usuarioId: user.id },
              })
            ).enviadoEm,
          ).toBeNull();
        },
      },
      'http://localhost:3000/ativar',
    );
    expect(await worker.executar()).toBe('ENVIADO');
    const after = await database.conviteAdministrador.findUniqueOrThrow({
      where: { usuarioId: user.id },
    });
    expect(after.tokenHash).not.toBe(before.tokenHash);
    expect(after.tentativas).toBe(2);
    expect(
      JSON.stringify(
        await database.eventoAuditoria.findMany({
          where: { entidade: { not: 'LOCAL_ESTOQUE' } },
        }),
      ),
    ).not.toContain('falha do provedor');
  });

  it('recupera worker interrompido e rejeita confirmação atrasada de lease anterior', async () => {
    const user = await onboarding();
    await solicitar(user.id);
    const token = randomBytes(32).toString('base64url');
    const first = await repository.obterEntrega(hash(token));
    expect(first).not.toBeNull();
    expect(await repository.obterEntrega(hash('outro'))).toBeNull();
    await database.conviteAdministrador.update({
      where: { usuarioId: user.id },
      data: { leaseAte: new Date(0) },
    });
    const second = await repository.obterEntrega(hash('novo'));
    expect(second!.tentativaId).not.toBe(first!.tentativaId);
    expect(await repository.concluirEntrega(first!, true)).toBe(false);
    expect((await ativar(token)).statusCode).toBe(400);
    expect(await repository.concluirEntrega(second!, true)).toBe(true);
  });

  it('processadores concorrentes não assumem a mesma intenção', async () => {
    const user = await onboarding();
    await solicitar(user.id);
    const results = await Promise.all([
      repository.obterEntrega(hash('primeira')),
      repository.obterEntrega(hash('segunda')),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(
      (
        await database.conviteAdministrador.findUniqueOrThrow({
          where: { usuarioId: user.id },
        })
      ).tentativas,
    ).toBe(1);
  });

  it('preserva consumo se a ativação preceder a confirmação SMTP no banco', async () => {
    const user = await onboarding();
    await solicitar(user.id);
    const token = randomBytes(32).toString('base64url');
    const entrega = await repository.obterEntrega(hash(token));
    expect(entrega).not.toBeNull();
    expect((await ativar(token)).statusCode).toBe(200);
    expect(await repository.concluirEntrega(entrega!, true)).toBe(true);
    expect(
      (
        await database.conviteAdministrador.findUniqueOrThrow({
          where: { usuarioId: user.id },
        })
      ).estado,
    ).toBe('CONSUMIDO');
    expect((await ativar(token)).statusCode).toBe(400);
  });

  it('não ativa conta bloqueada nem empresa bloqueada', async () => {
    const { user, token, worker } = await convite();
    await database.empresa.update({
      where: { id: user.empresaId! },
      data: { status: 'BLOQUEADA' },
    });
    expect((await ativar(token)).statusCode).toBe(400);
    await database.empresa.update({
      where: { id: user.empresaId! },
      data: { status: 'ATIVA' },
    });
    await database.usuario.update({
      where: { id: user.id },
      data: { estado: 'BLOQUEADA' },
    });
    expect((await ativar(token)).statusCode).toBe(400);
    expect(await worker.executar()).toBe('VAZIO');
  });

  it('RLS fecha leitura e DML direto e funções administrativas rejeitam contexto ausente', async () => {
    await convite();
    for (const table of ['convites_administrador', 'convite_limites']) {
      for (const operation of [
        `SELECT * FROM public.${table}`,
        `DELETE FROM public.${table}`,
      ]) {
        await expect(runtime.query(operation)).rejects.toThrow(
          /permission denied/,
        );
      }
      const { rows } = await pool.query(
        'SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = $1',
        [table],
      );
      expect(rows[0]).toMatchObject({
        relrowsecurity: true,
        relforcerowsecurity: true,
      });
    }
    await expect(
      runtime.query(
        'SELECT public.korus_admin_criar_administrador($1::uuid, $2, $3)',
        [randomUUID(), 'Ataque', 'ataque@empresa.test'],
      ),
    ).rejects.toMatchObject({ code: 'K0403' });
  });

  it('funções de consulta exigem contexto global, grants restritos e não abrem SELECT direto no runtime', async () => {
    const first = await onboarding();
    const empresaId = first.empresaId!;
    for (const signature of [
      'public.korus_admin_listar_administradores(uuid,integer,integer)',
      'public.korus_admin_consultar_administrador(uuid,uuid)',
      'public.korus_admin_consultar_convite(uuid,uuid)',
    ]) {
      const { rows } = await pool.query(
        `
        SELECT pg_get_userbyid(p.proowner) AS owner, p.prosecdef AS definer,
          'search_path=pg_catalog, pg_temp' = ANY(p.proconfig) AS safe_path,
          has_function_privilege('korus_runtime', p.oid, 'EXECUTE') AS runtime_execute,
          COALESCE((SELECT bool_or(a.privilege_type = 'EXECUTE')
            FROM aclexplode(p.proacl) a WHERE a.grantee = 0), false) AS public_execute
        FROM pg_proc p WHERE p.oid = $1::regprocedure`,
        [signature],
      );
      expect(rows[0]).toMatchObject({
        owner: 'korus_migrator',
        definer: true,
        safe_path: true,
        runtime_execute: true,
        public_execute: false,
      });
    }
    await expect(
      runtime.query(
        'SELECT public.korus_admin_listar_administradores($1::uuid, 1, 20)',
        [empresaId],
      ),
    ).rejects.toMatchObject({ code: 'K0403' });
    await expect(
      runtime.query(
        'SELECT public.korus_admin_consultar_administrador($1::uuid, $2::uuid)',
        [empresaId, first.id],
      ),
    ).rejects.toMatchObject({ code: 'K0403' });
    await expect(
      runtime.query(
        'SELECT public.korus_admin_consultar_convite($1::uuid, $2::uuid)',
        [empresaId, first.id],
      ),
    ).rejects.toMatchObject({ code: 'K0403' });

    const client = await runtime.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT public.korus_admin_contexto($1::uuid)', [
        atorId,
      ]);
      const direct = await client.query(
        'SELECT count(*)::integer AS total FROM public.usuarios',
      );
      expect(direct.rows[0].total).toBe(0);
      const projected = await client.query(
        'SELECT public.korus_admin_listar_administradores($1::uuid, 1, 20) AS dados',
        [empresaId],
      );
      expect(projected.rows[0].dados.total).toBe(1);
      expect(projected.rows[0].dados.itens[0].id).toBe(first.id);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  it('falha de auditoria reverte onboarding e ativação sem consumir convite', async () => {
    const { user, token } = await convite();
    await pool.query(
      `CREATE FUNCTION public.korus_test_rejeitar_auditoria_convite() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha controlada'; END $$`,
    );
    await pool.query(
      `CREATE TRIGGER korus_test_rejeitar_auditoria_convite BEFORE INSERT ON public.eventos_auditoria FOR EACH ROW EXECUTE FUNCTION public.korus_test_rejeitar_auditoria_convite()`,
    );
    try {
      expect((await ativar(token)).statusCode).toBe(500);
      expect(
        await database.usuarioCredencial.count({
          where: { usuarioId: user.id },
        }),
      ).toBe(0);
      expect(
        (
          await database.conviteAdministrador.findUniqueOrThrow({
            where: { usuarioId: user.id },
          })
        ).consumidoEm,
      ).toBeNull();
      const before = await database.empresa.count();
      const response = await app.inject({
        method: 'POST',
        url: '/super-admin/empresas',
        headers,
        payload: {
          ...cadastro,
          cnpj: '11444777000161',
          primeiraFilial: {
            ...cadastro.primeiraFilial,
            cnpj: '11444777000161',
          },
          administrador: { nome: 'Outro', email: 'outro@empresa.test' },
        },
      });
      expect(response.statusCode).toBe(500);
      expect(await database.empresa.count()).toBe(before);
    } finally {
      await pool.query(
        'DROP TRIGGER korus_test_rejeitar_auditoria_convite ON public.eventos_auditoria',
      );
      await pool.query(
        'DROP FUNCTION public.korus_test_rejeitar_auditoria_convite()',
      );
    }
    expect((await ativar(token)).statusCode).toBe(200);
  });
});
