import { Controller, Get, Post, Req } from '@nestjs/common';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { randomUUID } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module.js';
import { configureAuthHttp } from '../src/auth/auth-http.js';
import { AuthConfig } from '../src/auth/auth.config.js';
import { hashToken } from '../src/auth/auth.service.js';
import type {
  AuthorizationRequest,
  FilialAuthorizationContext,
  TenantAuthorizationContext,
} from '../src/authorization/authorization-context.js';
import {
  RequireConsolidatedRead,
  RequireFilialAccess,
} from '../src/authorization/authorization.decorators.js';
import { AuthorizationModule } from '../src/authorization/authorization.module.js';
import { AuthorizedTenantTransactionExecutor } from '../src/authorization/authorized-transaction-executor.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import { prismaTransactionOperation } from '../src/database/prisma-transaction-executors.js';
import {
  PrismaClient,
  type UsuarioPerfil,
} from '../src/generated/prisma/client.js';
import { criarHashDeSenha } from '../src/identidades/domain/senha.js';
import { cadastroPersistidoParaTeste } from './empresa-cadastro.fixture.js';

@Controller('teste-modular/empresas/:empresaId')
class ProvaCapacidadesController {
  constructor(private readonly executor: AuthorizedTenantTransactionExecutor) {}

  @Get('catalogo')
  @RequireConsolidatedRead()
  consolidado(@Req() req: AuthorizationRequest) {
    return this.ler(req.authorizationContext as TenantAuthorizationContext);
  }

  @Get('filiais/:filialId/catalogo')
  @RequireFilialAccess()
  filial(@Req() req: AuthorizationRequest) {
    return this.ler(req.authorizationContext as TenantAuthorizationContext);
  }

  @Post('filiais/:filialId/catalogo')
  @RequireFilialAccess()
  escrever(@Req() req: AuthorizationRequest) {
    return this.executor.write(
      req.authorizationContext as FilialAuthorizationContext,
      prismaTransactionOperation(async (_tx, modulos) => {
        await modulos.exigirCapacidade('CATALOGO');
        return { autorizado: true };
      }),
    );
  }

  private ler(contexto: TenantAuthorizationContext) {
    return this.executor.read(
      contexto,
      prismaTransactionOperation(async (_tx, modulos) => {
        await modulos.exigirCapacidade('CATALOGO');
        return { clientes: await modulos.possuiCapacidade('CLIENTES') };
      }),
      { sqlReadOnly: true, consistentSnapshot: true },
    );
  }
}

const origin = 'http://localhost:3000';
const senha = 'senha-local-para-fotografia';
const iniciais = ['CATALOGO', 'CLIENTES', 'ESTOQUE', 'VENDAS_CAIXA'];

describe('fotografia modular via Fastify e PostgreSQL', () => {
  let app: NestFastifyApplication;
  let pool: Pool;
  let runtime: Pool;
  let db: PrismaClient;
  let senhaHash: string;

  async function abrir() {
    const auth = new AuthConfig({ AUTH_TRUSTED_ORIGINS: origin });
    const module = await Test.createTestingModule({
      imports: [AppModule, AuthorizationModule],
      controllers: [ProvaCapacidadesController],
    })
      .overrideProvider(DatabaseConfig)
      .useValue({ url: process.env.TEST_DATABASE_URL })
      .overrideProvider(AuthConfig)
      .useValue(auth)
      .compile();
    const inst = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
      { logger: false },
    );
    await configureAuthHttp(inst, auth);
    await inst.init();
    return inst;
  }

  beforeAll(async () => {
    if (
      !process.env.TEST_MIGRATION_DATABASE_URL ||
      !process.env.TEST_DATABASE_URL
    )
      throw new Error('Conexões descartáveis obrigatórias.');
    pool = new Pool({
      connectionString: process.env.TEST_MIGRATION_DATABASE_URL,
    });
    runtime = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    db = new PrismaClient({ adapter: new PrismaPg(pool) });
    senhaHash = await criarHashDeSenha(senha);
    app = await abrir();
  });

  afterAll(async () => {
    await app?.close();
    await db?.$disconnect();
    await pool?.end();
    await runtime?.end();
  });

  function empresa() {
    const cadastro = cadastroPersistidoParaTeste();
    return db.empresa.create({
      data: {
        ...cadastro,
        filiais: {
          create: [
            {
              cnpj: cadastro.cnpj,
              nome: 'Matriz',
              endereco: 'Teste',
              contato: 'Teste',
            },
            {
              cnpj: cadastro.cnpj.slice(0, 8) + '000200',
              nome: 'Outra',
              endereco: 'Teste',
              contato: 'Teste',
            },
          ],
        },
      },
      include: { filiais: true },
    });
  }

  function usuario(
    perfil: UsuarioPerfil,
    empresaId?: string,
    filialId?: string,
  ) {
    return db.usuario.create({
      data: {
        nome: 'Usuário sintético',
        email: randomUUID() + '@fotografia.test',
        perfil,
        empresaId,
        filialId,
        estado: 'ATIVA',
        habilitada: true,
        credencial: { create: { senhaHash } },
      },
    });
  }

  function login(email: string) {
    return app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { origin },
      payload: { email, senha },
    });
  }

  function lerCookie(resposta: Awaited<ReturnType<typeof login>>) {
    expect(resposta.statusCode, resposta.body).toBe(200);
    const cookie = resposta.cookies.find((c) => c.name === 'korus_session');
    if (!cookie) throw new Error('Cookie esperado.');
    return cookie.value;
  }

  const headers = (token: string) => ({
    origin,
    cookie: 'korus_session=' + token,
  });
  const sessao = (token: string) =>
    app.inject({ url: '/auth/session', headers: headers(token) });
  const admin = async () =>
    lerCookie(await login((await usuario('SUPER_ADMIN')).email));
  function alterar(
    token: string,
    empresaId: string,
    versao: string,
    codigos: string[],
  ) {
    return app.inject({
      method: 'PATCH',
      url: '/super-admin/empresas/' + empresaId + '/modulos',
      headers: headers(token),
      payload: {
        versaoEsperada: versao,
        justificativa: 'Teste de fotografia',
        alteracoes: codigos.map((codigo) => ({ codigo, habilitado: false })),
      },
    });
  }

  async function fotografia(token: string) {
    const captura = await db.sessao.findUniqueOrThrow({
      where: { tokenHash: hashToken(token) },
      include: { modulos: { orderBy: { codigo: 'asc' } } },
    });
    return { ...captura, codigos: captura.modulos.map(({ codigo }) => codigo) };
  }

  it('persiste estados diferentes na mesma empresa e recaptura apenas no novo login', async () => {
    const loja = await empresa();
    const ana = await usuario('ADMINISTRADOR', loja.id);
    const bruno = await usuario('ADMINISTRADOR', loja.id);
    const original = lerCookie(await login(ana.email));
    const superAdmin = await admin();
    const antes = await fotografia(original);
    expect(antes).toMatchObject({
      empresaSnapshotId: loja.id,
      versaoModular: 1n,
      codigos: iniciais,
    });
    expect(antes.modulos.every(({ empresaId }) => empresaId === loja.id)).toBe(
      true,
    );
    const publica = await sessao(original);
    expect(publica.headers['cache-control']).toBe('no-store');
    expect(publica.json().capacidades).toEqual(iniciais);
    expect(publica.body).not.toContain(antes.id);
    expect(publica.body).not.toContain(original);
    expect((await sessao(superAdmin)).json().capacidades).toEqual([]);
    const tema = '/super-admin/empresas/' + loja.id + '/white-label';
    expect(
      (await app.inject({ url: tema, headers: headers(superAdmin) })).json(),
    ).toMatchObject({ habilitado: false });
    const editar = await app.inject({
      method: 'PATCH',
      url: tema + '/rascunho',
      headers: headers(superAdmin),
      payload: { revisao: 0, nomeExibicao: 'Teste' },
    });
    expect(editar.statusCode).toBe(403);
    expect(editar.json().code).toBe('MODULE_DISABLED');

    expect(
      (await alterar(superAdmin, loja.id, '1', ['CLIENTES'])).statusCode,
    ).toBe(200);
    const segundo = lerCookie(await login(bruno.email));
    expect((await fotografia(segundo)).versaoModular).toBe(2n);
    expect((await sessao(segundo)).json().capacidades).toEqual([
      'CATALOGO',
      'ESTOQUE',
      'VENDAS_CAIXA',
    ]);
    expect((await sessao(original)).json().capacidades).toEqual(iniciais);
    for (const filial of loja.filiais) {
      const contexto = await app.inject({
        url: '/empresas/' + loja.id + '/filiais/' + filial.id + '/contexto',
        headers: headers(original),
      });
      expect(contexto.statusCode).toBe(200);
      expect(contexto.body).not.toContain(antes.id);
      expect((await sessao(original)).json().capacidades).toEqual(iniciais);
    }
    const nova = lerCookie(await login(ana.email));
    expect((await sessao(original)).statusCode).toBe(401);
    expect((await fotografia(original)).revokedAt).not.toBeNull();
    expect((await fotografia(nova)).versaoModular).toBe(2n);
    expect((await sessao(segundo)).statusCode).toBe(200);
    await app.close();
    app = await abrir();
    expect((await sessao(nova)).json().capacidades).toEqual([
      'CATALOGO',
      'ESTOQUE',
      'VENDAS_CAIXA',
    ]);
  });

  it('revalida escopo antes da capacidade, em leituras READ ONLY e escritas', async () => {
    const loja = await empresa();
    const alheia = await empresa();
    const supervisor = await admin();
    const a = await usuario('ADMINISTRADOR', loja.id);
    const o = await usuario('OPERACIONAL', loja.id, loja.filiais[0].id);
    const anterior = lerCookie(await login(a.email));
    const raiz = '/teste-modular/empresas/' + loja.id;
    expect(
      (
        await app.inject({
          url: raiz + '/catalogo',
          headers: headers(anterior),
        })
      ).json(),
    ).toEqual({ clientes: true });

    expect((await alterar(supervisor, loja.id, '1', iniciais)).statusCode).toBe(
      200,
    );
    const atual = lerCookie(await login(a.email));
    const operador = lerCookie(await login(o.email));
    const vazia = await fotografia(atual);
    expect(vazia).toMatchObject({ versaoModular: 2n, codigos: [] });
    expect((await sessao(atual)).json().capacidades).toEqual([]);
    const filial = raiz + '/filiais/' + loja.filiais[0].id + '/catalogo';
    for (const method of ['GET', 'POST'] as const) {
      const resposta = await app.inject({
        method,
        url: filial,
        headers: {
          ...headers(atual),
          'x-capacidades': 'CATALOGO',
          'x-sessao-id': vazia.id,
        },
      });
      expect(resposta.statusCode).toBe(403);
      expect(resposta.json()).toMatchObject({
        statusCode: 403,
        code: 'MODULE_DISABLED',
        requestId: expect.any(String),
        message: 'Este módulo não está habilitado para a empresa.',
      });
    }
    for (const [url, token] of [
      [raiz.replace(loja.id, alheia.id) + '/catalogo', atual],
      [filial.replace(loja.filiais[0].id, loja.filiais[1].id), operador],
      [raiz + '/catalogo', operador],
      [filial, supervisor],
    ]) {
      const negada = await app.inject({ url, headers: headers(token) });
      expect(negada.statusCode).toBe(403);
      expect(negada.json().code).toBe('AUTHORIZATION');
    }
    const assinaturaErrada = await app.inject({
      url: filial,
      headers: {
        ...headers('a'.repeat(43)),
        'x-sessao-id': vazia.id,
      },
    });
    expect(assinaturaErrada.statusCode).toBe(401);

    await db.usuario.update({
      where: { id: o.id },
      data: { estado: 'BLOQUEADA' },
    });
    expect(
      (await app.inject({ url: filial, headers: headers(operador) }))
        .statusCode,
    ).toBe(401);
    await db.empresa.update({
      where: { id: loja.id },
      data: { status: 'BLOQUEADA' },
    });
    expect((await sessao(atual)).statusCode).toBe(401);
  });

  it('falha de modo fechado se a configuração estiver ausente ou incompleta', async () => {
    const incompleta = await empresa();
    const ausente = await empresa();
    const a = await usuario('ADMINISTRADOR', incompleta.id);
    const b = await usuario('ADMINISTRADOR', ausente.id);
    await db.empresaModulo.delete({
      where: {
        empresaId_codigo: { empresaId: incompleta.id, codigo: 'CATALOGO' },
      },
    });
    await db.$transaction([
      db.empresaModulo.deleteMany({ where: { empresaId: ausente.id } }),
      db.empresaConfiguracaoModular.delete({
        where: { empresaId: ausente.id },
      }),
    ]);
    for (const titular of [a, b]) {
      const falha = await login(titular.email);
      expect(falha.statusCode).toBe(503);
      expect(falha.cookies).toHaveLength(0);
      expect(await db.sessao.count({ where: { usuarioId: titular.id } })).toBe(
        0,
      );
      expect(
        await db.eventoAutenticacao.count({ where: { usuarioId: titular.id } }),
      ).toBe(0);
    }
  });

  async function aguardarBloqueadas(pid: number, total: number) {
    for (let tentativa = 0; tentativa < 150; tentativa++) {
      const {
        rows: [{ n }],
      } = await pool.query<{ n: number }>(
        `WITH RECURSIVE fila(pid) AS (
          SELECT $1::int
          UNION
          SELECT a.pid FROM pg_stat_activity a JOIN fila f ON f.pid = ANY(pg_blocking_pids(a.pid))
        ) SELECT count(*)::int - 1 AS n FROM fila`,
        [pid],
      );
      if (n >= total) return;
      await esperar(10);
    }
    throw new Error('Espera do login/PATCH na linha modular não observada.');
  }

  it('serializa login e PATCH e nunca captura um estado intermediário', async () => {
    const loja = await empresa();
    const pessoa = await usuario('ADMINISTRADOR', loja.id);
    const superior = await admin();
    const trava = await pool.connect();
    let mudar: ReturnType<typeof alterar> | undefined;
    let entrar: ReturnType<typeof login> | undefined;
    try {
      await trava.query('BEGIN');
      await trava.query(
        'SELECT versao FROM public.empresas_configuracoes_modulares WHERE empresa_id=$1 FOR UPDATE',
        [loja.id],
      );
      const {
        rows: [{ pid }],
      } = await trava.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
      mudar = Promise.resolve(alterar(superior, loja.id, '1', iniciais));
      await aguardarBloqueadas(pid, 1);
      entrar = Promise.resolve(login(pessoa.email));
      await aguardarBloqueadas(pid, 2);
      await trava.query('COMMIT');
      expect((await mudar).statusCode).toBe(200);
      const t = lerCookie(await entrar);
      const capturada = await fotografia(t);
      expect([1n, 2n]).toContain(capturada.versaoModular);
      expect(capturada.codigos).toEqual(
        capturada.versaoModular === 1n ? iniciais : [],
      );
    } finally {
      await trava.query('ROLLBACK');
      trava.release();
      await Promise.allSettled([mudar, entrar]);
    }
  });

  it('usa a mesma ordem de locks na administração de White-label e no PATCH de módulos', async () => {
    const loja = await empresa();
    const marca = await usuario('SUPER_ADMIN');
    const superior = await admin();
    const trx = await pool.connect();
    let mudar: ReturnType<typeof alterar> | undefined;
    try {
      await trx.query('BEGIN');
      await trx.query("SET LOCAL lock_timeout = '1s'");
      await trx.query('SELECT public.korus_admin_contexto($1)', [marca.id]);
      await trx.query('SELECT public.korus_admin_consultar_empresa($1,true)', [
        loja.id,
      ]);
      await trx.query(
        "SELECT set_config('app.white_label_empresa_id',$1,true)",
        [loja.id],
      );
      const {
        rows: [{ pid }],
      } = await trx.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
      mudar = Promise.resolve(alterar(superior, loja.id, '1', ['CLIENTES']));
      await aguardarBloqueadas(pid, 1);
      expect(
        (
          await trx.query(
            'SELECT public.korus_white_label_capacidade_atual() AS habilitado',
          )
        ).rows,
      ).toEqual([{ habilitado: false }]);
      await trx.query('COMMIT');
      expect((await mudar).statusCode).toBe(200);
    } finally {
      await trx.query('ROLLBACK');
      trx.release();
      await Promise.allSettled([mudar]);
    }
  });

  it('reverte fotografia e revogação da sessão anterior se o evento LOGIN falhar', async () => {
    const loja = await empresa();
    const p = await usuario('ADMINISTRADOR', loja.id);
    const anterior = lerCookie(await login(p.email));
    const superior = await admin();
    expect(
      (await alterar(superior, loja.id, '1', ['CLIENTES'])).statusCode,
    ).toBe(200);
    await pool.query(`CREATE FUNCTION public.teste_fotografia_falhar() RETURNS TRIGGER
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Falha sintética'; END $$;
      CREATE TRIGGER teste_fotografia_falhar BEFORE INSERT ON public.eventos_autenticacao
      FOR EACH ROW WHEN (NEW.acao = 'LOGIN') EXECUTE FUNCTION public.teste_fotografia_falhar();`);
    try {
      const negada = await login(p.email);
      expect(negada.statusCode).toBe(503);
      expect(negada.cookies).toHaveLength(0);
      expect(await db.sessao.count({ where: { usuarioId: p.id } })).toBe(1);
      expect(
        await db.eventoAutenticacao.count({
          where: { usuarioId: p.id, acao: 'LOGIN' },
        }),
      ).toBe(1);
      expect((await sessao(anterior)).json().capacidades).toEqual(iniciais);
      expect((await fotografia(anterior)).revokedAt).toBeNull();
    } finally {
      await pool.query(
        'DROP TRIGGER teste_fotografia_falhar ON public.eventos_autenticacao; DROP FUNCTION public.teste_fotografia_falhar()',
      );
    }
  });

  it('mantém cabeçalho imutável, FK composta e permissões restritas', async () => {
    const loja = await empresa();
    const outra = await empresa();
    const titular = await usuario('ADMINISTRADOR', loja.id);
    const t = lerCookie(await login(titular.email));
    const { id } = await fotografia(t);
    const {
      rows: [rls],
    } = await pool.query(`SELECT relrowsecurity, relforcerowsecurity
      FROM pg_class WHERE oid = 'public.sessoes_modulos'::regclass`);
    expect(rls).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
    const funcoes =
      await pool.query(`SELECT r.rolname AS dono, r.rolbypassrls AS bypass,
      p.prosecdef AS definidor, p.proconfig AS config,
      has_function_privilege('korus_runtime',p.oid,'EXECUTE') AS runtime,
      EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS publico
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner
      WHERE n.nspname='public' AND p.proname IN
        ('korus_auth_validar_com_fotografia','korus_capacidades_da_sessao','korus_white_label_capacidade_atual')`);
    expect(funcoes.rows).toEqual(
      Array.from({ length: 3 }, () => ({
        dono: 'korus_migrator',
        bypass: false,
        definidor: true,
        config: ['search_path=pg_catalog, pg_temp'],
        runtime: true,
        publico: false,
      })),
    );

    await expect(
      runtime.query('SELECT * FROM public.sessoes_modulos'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query("UPDATE public.sessoes_modulos SET codigo='OS'"),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query('UPDATE public.sessoes SET versao_modular=99'),
    ).rejects.toMatchObject({ code: '42501' });
    expect(
      (
        await runtime.query(
          'SELECT public.korus_capacidades_da_sessao($1,false) AS capacidades',
          [id],
        )
      ).rows,
    ).toEqual([{ capacidades: null }]);
    await expect(
      pool.query('UPDATE public.sessoes SET versao_modular=99 WHERE id=$1', [
        id,
      ]),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      pool.query(
        "INSERT INTO public.sessoes_modulos (sessao_id, empresa_id, codigo) VALUES ($1,$2,'ORDENS_SERVICO')",
        [id, outra.id],
      ),
    ).rejects.toMatchObject({ code: '23503' });
    expect((await sessao(t)).json().capacidades).toEqual(iniciais);
  });
});
