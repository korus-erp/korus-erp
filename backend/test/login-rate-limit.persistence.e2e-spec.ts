import { Test } from '@nestjs/testing';
import { APP_FILTER } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { randomBytes, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { Pool } from 'pg';
import { AuthModule } from '../src/auth/auth.module.js';
import { AuthConfig } from '../src/auth/auth.config.js';
import { AuthRepository } from '../src/auth/auth.repository.js';
import { configureAuthHttp } from '../src/auth/auth-http.js';
import { LoginRateLimitConfig } from '../src/auth/login-rate-limit.config.js';
import { loginKeys } from '../src/auth/login-rate-limit.service.js';
import { LoginTelemetry } from '../src/auth/login-telemetry.js';
import {
  LoginRateLimitRepository,
  type LoginPurgeResult,
} from '../src/auth/login-rate-limit.repository.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import { ApplicationExceptionFilter } from '../src/common/errors/application-exception.filter.js';
import * as passwords from '../src/identidades/domain/senha.js';

const origin = 'http://localhost:3000';
const secret = randomBytes(32).toString('hex');
const bffSecret = randomBytes(32).toString('hex');
const config = new LoginRateLimitConfig({
  LOGIN_RATE_LIMIT_HMAC_SECRET: secret,
  BFF_PROXY_SECRET: bffSecret,
});
const limits = [60, 10, 5],
  windows = [300, 900, 300];

describe('LOGIN-RL-01 — PostgreSQL 18 restrito, HTTP e concorrência', () => {
  let admin: Pool, runtime: Pool;
  let app: NestFastifyApplication, second: NestFastifyApplication;
  const user = randomUUID(),
    email = `${user}@login.test`,
    password = 'TesteRateLimit123';
  let revision: string;
  async function application() {
    const module = await Test.createTestingModule({
      imports: [AuthModule],
      providers: [
        { provide: APP_FILTER, useClass: ApplicationExceptionFilter },
      ],
    })
      .overrideProvider(DatabaseConfig)
      .useValue({ url: process.env.TEST_DATABASE_URL })
      .overrideProvider(AuthConfig)
      .useValue(new AuthConfig({ AUTH_TRUSTED_ORIGINS: origin }))
      .overrideProvider(LoginRateLimitConfig)
      .useValue(config)
      .compile();
    const result = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter({ trustProxy: config.trustProxy }),
      { logger: false },
    );
    await configureAuthHttp(result, result.get(AuthConfig));
    await result.init();
    await result.getHttpAdapter().getInstance().ready();
    return result;
  }
  beforeAll(async () => {
    if (
      !process.env.TEST_DATABASE_URL ||
      !process.env.TEST_MIGRATION_DATABASE_URL
    )
      throw new Error('PostgreSQL descartável obrigatório.');
    admin = new Pool({
      connectionString: process.env.TEST_MIGRATION_DATABASE_URL,
      max: 4,
    });
    runtime = new Pool({
      connectionString: process.env.TEST_DATABASE_URL,
      max: 12,
    });
    const hash = await passwords.criarHashDeSenha(password);
    await admin.query(
      "INSERT INTO public.usuarios(id,email,nome,perfil,estado,habilitada,updated_at) VALUES($1,$2,'Teste login','SUPER_ADMIN','ATIVA',true,clock_timestamp())",
      [user, email],
    );
    await admin.query(
      "INSERT INTO public.usuario_credenciais(id,usuario_id,senha_hash,algoritmo) VALUES(gen_random_uuid(),$1,$2,'scrypt')",
      [user, hash],
    );
    revision = (
      await admin.query(
        'SELECT versao FROM public.usuario_credenciais WHERE usuario_id=$1',
        [user],
      )
    ).rows[0].versao;
    app = await application();
    second = await application();
  });
  beforeEach(async () => {
    await app.get(LoginTelemetry).flush();
    await second.get(LoginTelemetry).flush();
    await admin.query(
      'TRUNCATE public.login_limites,public.login_admissoes,public.login_telemetria',
    );
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await app?.close();
    await second?.close();
    await runtime?.end();
    await admin?.end();
  });

  const keys = (account = 'a@test', ip = '192.0.2.1') =>
    loginKeys(config.hmacSecret, account, ip);
  async function admit(
    account = 'a@test',
    ip = '192.0.2.1',
    quotas = limits,
    durations = windows,
    pool = runtime,
  ) {
    return (
      await pool.query(
        'SELECT * FROM public.korus_login_admitir($1::text[],$2::int[],$3::int[])',
        [keys(account, ip), quotas, durations],
      )
    ).rows[0] as { receipt: string | null; retry_after: number };
  }
  async function counters() {
    return (
      await admin.query(
        'SELECT * FROM public.login_limites ORDER BY dimensao,chave',
      )
    ).rows;
  }
  const login = (
    account = email,
    pass = password,
    ip = '192.0.2.1',
    bff = false,
    target = app,
    extra: Record<string, string> = {},
  ) =>
    target.inject({
      method: 'POST',
      url: '/auth/login',
      remoteAddress: ip,
      headers: {
        origin,
        ...(bff
          ? {
              'x-korus-bff': '1',
              'x-korus-bff-secret': bffSecret,
              'x-korus-client-ip': ip,
            }
          : {}),
        ...extra,
      },
      payload: { email: account, senha: pass },
    });
  const finish = (receipt: string, token = randomBytes(32).toString('hex')) =>
    runtime.query(
      'SELECT * FROM public.korus_auth_login_limitado($1,$2,$3,$4)',
      [user, revision, token, receipt],
    );
  async function expire() {
    await admin.query(
      "UPDATE public.login_limites SET inicio=clock_timestamp()-interval '2 days',expira_em=clock_timestamp()-interval '1 second'",
    );
  }

  it.each(['IP', 'conta', 'par'])(
    'prova exatamente a cota de %s sob concorrência, sem consumo parcial',
    async (dimension) => {
      const n = dimension === 'IP' ? 60 : dimension === 'conta' ? 10 : 5;
      const results = await Promise.all(
        Array.from({ length: n + 15 }, (_, i) =>
          admit(
            dimension === 'IP' ? `a${i}@test` : 'a@test',
            dimension === 'conta' ? `192.0.2.${i + 1}` : '192.0.2.1',
          ),
        ),
      );
      expect(results.filter((r) => r.receipt)).toHaveLength(n);
      expect(results.filter((r) => !r.receipt)).toHaveLength(15);
      const rows = await counters();
      for (let d = 1; d <= 3; d++)
        expect(
          rows
            .filter((r) => r.dimensao === d)
            .reduce((total, r) => total + r.admissoes, 0),
        ).toBe(n);
      expect(
        results.filter((r) => !r.receipt).every((r) => r.retry_after > 0),
      ).toBe(true);
      expect(
        Number(
          (await admin.query('SELECT count(*) FROM public.login_admissoes'))
            .rows[0].count,
        ),
      ).toBe(n);
    },
  );
  it('NAT permite pares distintos; conta distribuída esgota sem consumir outros IPs', async () => {
    for (let i = 0; i < 5; i++) {
      expect((await admit('a@test')).receipt).toBeTruthy();
      expect((await admit('b@test')).receipt).toBeTruthy();
    }
    expect((await admit('a@test')).receipt).toBeNull();
    expect((await admit('b@test')).receipt).toBeNull();
    for (let i = 2; i < 7; i++)
      expect((await admit('a@test', `192.0.2.${i}`)).receipt).toBeTruthy();
    const before = await counters();
    expect((await admit('a@test', '192.0.2.99')).receipt).toBeNull();
    expect(await counters()).toEqual(before);
    expect((await admit('c@test', '192.0.2.1')).receipt).toBeTruthy();
  });
  it('rejeições repetidas não prolongam janelas; Retry-After considera o maior prazo e ceil', async () => {
    for (let i = 0; i < 5; i++) await admit();
    await admin.query(
      "UPDATE public.login_limites SET inicio=clock_timestamp()-interval '100 seconds',expira_em=clock_timestamp()+interval '120.8 seconds',admissoes=sequencia,reset_ate=0 WHERE dimensao=3",
    );
    await admin.query(
      "UPDATE public.login_limites SET inicio=clock_timestamp()-interval '100 seconds',expira_em=clock_timestamp()+interval '600.8 seconds',admissoes=10,sequencia=10,reset_ate=0 WHERE dimensao=2",
    );
    const before = await counters();
    for (let i = 0; i < 3; i++)
      expect(await admit()).toEqual({ receipt: null, retry_after: 601 });
    expect(await counters()).toEqual(before);
  });
  it('expiração independe do expurgo; amostra de relógio após espera libera no limite', async () => {
    for (let i = 0; i < 5; i++) await admit();
    const old = (await counters()).find((r) => r.dimensao === 3).geracao;
    await expire();
    const next = await admit();
    expect(next.receipt).toBeTruthy();
    const rows = await counters();
    expect(rows.every((r) => r.admissoes === 1)).toBe(true);
    expect(rows.find((r) => r.dimensao === 3).geracao).not.toBe(old);
    // Replace only the clock sample in the disposable DB to hit exact equality.
    const definition = (
      await admin.query(
        "SELECT pg_get_functiondef('public.korus_login_admitir(text[],integer[],integer[])'::regprocedure) AS definition",
      )
    ).rows[0].definition as string;
    const boundary = (
      await admin.query(
        'SELECT max(expira_em)::text AS boundary FROM public.login_limites',
      )
    ).rows[0].boundary;
    try {
      await admin.query(
        definition.replace(
          'agora := clock_timestamp();',
          `agora := '${boundary}'::timestamptz;`,
        ),
      );
      expect((await admit()).receipt).toBeTruthy();
      expect((await counters()).every((r) => r.admissoes === 1)).toBe(true);
    } finally {
      await admin.query(definition);
    }
  });
  it('reset conserva IP, pares diferentes e admissões posteriores; sucessos fora de ordem e repetição', async () => {
    const a = (await admit(email)).receipt!;
    const b = (await admit(email)).receipt!;
    await admit(email, '192.0.2.2'); // later account admission, different pair
    await finish(b); // reset up to B, preserving the later account and other pair
    await finish(a); // earlier success cannot move the watermark backwards
    const rows = await counters();
    expect(
      rows.find((r) => r.dimensao === 1 && r.chave === keys(email)[0])
        .admissoes,
    ).toBe(2);
    expect(rows.find((r) => r.dimensao === 2).admissoes).toBe(1);
    expect(
      rows.find((r) => r.dimensao === 3 && r.chave === keys(email)[2])
        .admissoes,
    ).toBe(0);
    expect(
      rows.find(
        (r) => r.dimensao === 3 && r.chave === keys(email, '192.0.2.2')[2],
      ).admissoes,
    ).toBe(1);
    await expect(finish(a)).rejects.toThrow();
    expect(await counters()).toEqual(rows);
    const c = (await admit(email)).receipt!; // empty pair starts a fresh generation
    await admit(email);
    await finish(c);
    expect(
      (await counters()).find(
        (r) => r.dimensao === 3 && r.chave === keys(email)[2],
      ).admissoes,
    ).toBe(1);
  });
  it('amostra relógio após o lock; expiração enquanto aguarda não usa instante obsoleto', async () => {
    for (let i = 0; i < 5; i++) await admit();
    const blocker = await admin.connect();
    await blocker.query('BEGIN');
    await blocker.query(
      'SELECT pg_advisory_xact_lock(public.korus_login_lock_id(3,$1))',
      [keys()[2]],
    );
    const waiting = admit();
    try {
      await vi.waitFor(
        async () => {
          const result = await runtime.query(
            "SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename='korus_runtime' AND wait_event_type='Lock' AND query LIKE '%korus_login_admitir%'",
          );
          expect(result.rows[0].n).toBeGreaterThan(0);
        },
        { timeout: 3000, interval: 10 },
      );
      await expire();
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
    }
    expect((await waiting).receipt).toBeTruthy();
    expect((await counters()).every((r) => r.admissoes === 1)).toBe(true);
  });
  it('reset e admissões simultâneos preservam tudo posterior à posição de cada sucesso', async () => {
    const a = (await admit(email)).receipt!,
      b = (await admit(email)).receipt!;
    await Promise.all([finish(b), finish(a), admit(email), admit(email)]);
    const rows = await counters();
    expect(rows.find((r) => r.dimensao === 1).admissoes).toBe(4);
    expect(rows.find((r) => r.dimensao === 2).admissoes).toBe(2);
    expect(rows.find((r) => r.dimensao === 3).admissoes).toBe(2);
  });
  it('reset atrasado não altera nova geração, inclusive após remoção/recriação (ABA)', async () => {
    const a = (await admit(email)).receipt!;
    await expire();
    await admin.query(
      "UPDATE public.login_limites SET inicio=clock_timestamp()-interval '3 days',expira_em=clock_timestamp()-interval '2 days'",
    );
    await runtime.query('SELECT public.korus_login_expurgar(500)');
    const b = (await admit(email)).receipt!;
    const before = await counters();
    await finish(a);
    expect(await counters()).toEqual(before);
    await finish(b);
    expect((await counters()).find((r) => r.dimensao === 1).admissoes).toBe(1);
  });
  it('falha intermediária e falha de COMMIT revertem todas as dimensões/recibo e impedem lookup/scrypt', async () => {
    const lookup = vi.spyOn(app.get(AuthRepository), 'credencial');
    const scrypt = vi.spyOn(passwords, 'verificarSenha');
    await admin.query(
      "CREATE FUNCTION public.test_login_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha sintética secreta'; END $$",
    );
    try {
      for (const deferred of [false, true]) {
        await admin.query(
          deferred
            ? 'CREATE CONSTRAINT TRIGGER test_login_failure AFTER INSERT ON public.login_admissoes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.test_login_fail()'
            : 'CREATE TRIGGER test_login_failure BEFORE INSERT ON public.login_admissoes FOR EACH ROW EXECUTE FUNCTION public.test_login_fail()',
        );
        const result = await login();
        expect(result.statusCode).toBe(503);
        expect(result.headers['retry-after']).toBe('30');
        expect(result.headers['cache-control']).toBe('no-store');
        expect(result.headers['set-cookie']).toBeUndefined();
        expect(result.body).not.toContain('sintética');
        expect(await counters()).toEqual([]);
        expect(
          (
            await admin.query(
              'SELECT count(*)::int AS n FROM public.login_admissoes',
            )
          ).rows[0].n,
        ).toBe(0);
        await admin.query(
          'DROP TRIGGER test_login_failure ON public.login_admissoes',
        );
      }
      expect(lookup).not.toHaveBeenCalled();
      expect(scrypt).not.toHaveBeenCalled();
    } finally {
      await admin.query(
        'DROP TRIGGER IF EXISTS test_login_failure ON public.login_admissoes',
      );
      await admin.query('DROP FUNCTION public.test_login_fail()');
    }
  });
  it('falha de reset/commit não substitui sessão nem conclui autenticação; admissão permanece', async () => {
    const first = await login();
    expect(first.statusCode).toBe(200);
    const session = String(first.headers['set-cookie'])
      .split(';')[0]!
      .split('=')[1]!;
    await admin.query(
      "CREATE FUNCTION public.test_login_reset_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'reset falhou'; END $$",
    );
    await admin.query(
      'CREATE CONSTRAINT TRIGGER test_login_reset_failure AFTER UPDATE ON public.login_limites DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.reset_ate>OLD.reset_ate) EXECUTE FUNCTION public.test_login_reset_fail()',
    );
    try {
      const result = await login();
      expect(result.statusCode).toBe(503);
      expect(result.headers['set-cookie']).toBeUndefined();
      expect(
        (
          await app.inject({
            method: 'GET',
            url: '/auth/session',
            cookies: { korus_session: session },
          })
        ).statusCode,
      ).toBe(200);
      expect((await counters()).find((r) => r.dimensao === 2).admissoes).toBe(
        1,
      );
    } finally {
      await admin.query(
        'DROP TRIGGER test_login_reset_failure ON public.login_limites',
      );
      await admin.query('DROP FUNCTION public.test_login_reset_fail()');
    }
  });
  it('API e BFF compartilham cotas, ignoram spoofing e bloqueiam antes de lookup/scrypt', async () => {
    const lookup = vi.spyOn(app.get(AuthRepository), 'credencial');
    const scrypt = vi.spyOn(passwords, 'verificarSenha');
    for (let i = 0; i < 5; i++)
      expect(
        (
          await login(email, 'errada', '192.0.2.1', i % 2 === 0, app, {
            'x-forwarded-for': `203.0.113.${i}`,
            'x-real-ip': `203.0.113.${i}`,
          })
        ).statusCode,
      ).toBe(401);
    expect(lookup).toHaveBeenCalledTimes(5);
    expect(scrypt).toHaveBeenCalledTimes(5);
    const blocked = await login(email, password, '::ffff:192.0.2.1', true);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['retry-after']).toBe('300');
    expect(blocked.headers['cache-control']).toBe('no-store');
    expect(blocked.json()).toMatchObject({
      statusCode: 429,
      code: 'VALIDATION',
      message: 'Muitas tentativas de acesso. Tente novamente mais tarde.',
      requestId: expect.any(String),
    });
    expect(lookup).toHaveBeenCalledTimes(5);
    expect(scrypt).toHaveBeenCalledTimes(5);
    await expire();
    expect((await login()).statusCode).toBe(200);
  });
  it('BFF ausente/inválido recebe 403; IP inválido recebe 503 e nenhum deles consome cota', async () => {
    for (const headers of [
      { 'x-korus-bff': '1' },
      { 'x-korus-client-ip': '192.0.2.1' },
      { 'x-korus-bff-secret': 'invalid' },
      { 'x-korus-bff': '1', 'x-korus-bff-secret': bffSecret + bffSecret },
    ] as Record<string, string>[]) {
      const result = await login(
        email,
        password,
        '192.0.2.1',
        false,
        app,
        headers,
      );
      expect(result.statusCode).toBe(403);
      expect(result.body).not.toContain(bffSecret);
    }
    const result = await login(email, password, '192.0.2.1', true, app, {
      'x-korus-client-ip': '192.0.2.1, 203.0.113.1',
    });
    expect(result.statusCode).toBe(503);
    expect(result.headers['retry-after']).toBe('30');
    expect(await counters()).toEqual([]);
  });
  it('duas instâncias compartilham cota e reinicialização não perde contadores', async () => {
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        login(
          'ausente@test',
          'errada',
          '192.0.2.1',
          true,
          i % 2 === 0 ? app : second,
        ),
      ),
    );
    expect(results.filter((r) => r.statusCode === 401)).toHaveLength(5);
    expect(results.filter((r) => r.statusCode === 429)).toHaveLength(7);
    await second.close();
    second = await application();
    expect(
      (await login('ausente@test', 'errada', '192.0.2.1', true, second))
        .statusCode,
    ).toBe(429);
  });
  it('contas existentes, ausentes e bloqueadas recebem o mesmo erro e cota; mede tempos sem alegar tempo constante', async () => {
    const measurements: Record<string, number[]> = {
      existing: [],
      missing: [],
      blocked: [],
    };
    const blockedId = randomUUID(),
      blockedEmail = `${blockedId}@login.test`;
    await admin.query(
      "INSERT INTO public.usuarios(id,email,nome,perfil,estado,habilitada,updated_at) SELECT $1,$2,'Teste bloqueado','SUPER_ADMIN','BLOQUEADA',true,clock_timestamp()",
      [blockedId, blockedEmail],
    );
    await admin.query(
      'INSERT INTO public.usuario_credenciais(id,usuario_id,senha_hash,algoritmo) SELECT gen_random_uuid(),$1,senha_hash,algoritmo FROM public.usuario_credenciais WHERE usuario_id=$2',
      [blockedId, user],
    );
    const bodies: unknown[] = [];
    for (const [kind, account] of [
      ['existing', email],
      ['missing', 'missing@test'],
      ['blocked', blockedEmail],
    ]) {
      for (let i = 0; i < 6; i++) {
        const started = performance.now();
        const result = await login(
          account,
          kind === 'blocked' ? password : 'errada',
        );
        measurements[kind!]!.push(performance.now() - started);
        expect(result.statusCode).toBe(i < 5 ? 401 : 429);
        const { requestId: _, ...body } = result.json();
        if (i === 0) bodies.push(body);
      }
    }
    expect(bodies[0]).toEqual(bodies[1]);
    expect(bodies[1]).toEqual(bodies[2]);
    process.stdout.write(
      'LOGIN_TIMING_MS ' + JSON.stringify(measurements) + '\n',
    );
  });
  it('rate limit preserva sessão, sessão única, logout, cookies, Origin/CSRF e 15 minutos', async () => {
    const token = (response: { headers: Record<string, unknown> }) =>
      String(response.headers['set-cookie']).match(
        /korus_session=([^;]+)/,
      )![1]!;
    const first = await login();
    expect(String(first.headers['set-cookie'])).toContain('HttpOnly');
    expect(String(first.headers['set-cookie'])).toContain('SameSite=Lax');
    const old = token(first);
    for (let i = 0; i < 5; i++) await login(email, 'errada');
    expect((await login()).statusCode).toBe(429);
    const validate = (value: string) =>
      app.inject({
        method: 'GET',
        url: '/auth/session',
        cookies: { korus_session: value },
      });
    expect((await validate(old)).statusCode).toBe(200);
    expect(
      (
        await login(email, password, '192.0.2.1', false, app, {
          origin: 'http://evil.test',
        })
      ).statusCode,
    ).toBe(403);
    await expire();
    const next = token(await login());
    expect((await validate(old)).statusCode).toBe(401);
    expect((await validate(next)).statusCode).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/auth/logout',
          headers: { origin },
          cookies: { korus_session: next },
        })
      ).statusCode,
    ).toBe(204);
    expect((await validate(next)).statusCode).toBe(401);
    const idle = token(await login());
    await admin.query(
      "UPDATE public.sessoes SET last_activity_at=clock_timestamp()-interval '15 minutes' WHERE usuario_id=$1 AND revoked_at IS NULL",
      [user],
    );
    expect((await validate(idle)).statusCode).toBe(401);
  });
  it('expurgo restrito em lotes é concorrente, recuperável e não remove janela ativa', async () => {
    for (let i = 0; i < 4; i++) await admit(`a${i}@test`);
    await admin.query(
      "UPDATE public.login_limites SET inicio=clock_timestamp()-interval '3 days',expira_em=clock_timestamp()-interval '2 days' WHERE dimensao=3",
    );
    await admin.query(
      "UPDATE public.login_admissoes SET expira_em=clock_timestamp()-interval '2 days'",
    );
    await admin.query(
      "INSERT INTO public.login_telemetria(hora,evento,quantidade,total_ms,max_ms) VALUES(clock_timestamp()-interval '31 days','success',1,0,0),(clock_timestamp(),'success',1,0,0)",
    );
    const purge = () =>
      runtime.query('SELECT public.korus_login_expurgar(2) AS result');
    const results = await Promise.all([purge(), purge()]);
    expect(
      results.every(
        (r) => r.rows[0].result.counters <= 2 && r.rows[0].result.receipts <= 2,
      ),
    ).toBe(true);
    await purge();
    expect((await counters()).some((r) => r.dimensao === 3)).toBe(false);
    expect((await counters()).find((r) => r.dimensao === 1).admissoes).toBe(4);
    expect(
      (
        await admin.query(
          "SELECT count(*)::int AS n FROM public.login_telemetria WHERE evento<>'storage'",
        )
      ).rows[0].n,
    ).toBe(1);
    expect((await admit()).receipt).toBeTruthy();
  });
  it('runtime NOBYPASSRLS só tem funções fixas; tabelas/SQL auxiliar e dados operacionais ficam protegidos', async () => {
    const role = (
      await runtime.query(
        'SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user',
      )
    ).rows[0];
    expect(role).toEqual({ rolsuper: false, rolbypassrls: false });
    for (const table of [
      'login_limites',
      'login_admissoes',
      'login_telemetria',
    ]) {
      for (const sql of [
        `SELECT * FROM public.${table}`,
        `DELETE FROM public.${table}`,
        `UPDATE public.${table} SET ${table === 'login_telemetria' ? 'quantidade=1' : table === 'login_admissoes' ? 'id=gen_random_uuid()' : 'admissoes=0'}`,
      ])
        await expect(runtime.query(sql)).rejects.toThrow();
      expect(
        (
          await admin.query(
            'SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid=$1::regclass',
            [`public.${table}`],
          )
        ).rows[0],
      ).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
    }
    await expect(
      runtime.query("SELECT public.korus_login_lock_id(1,repeat('a',64))"),
    ).rejects.toThrow();
    const functions = await admin.query(
      "SELECT p.proname,p.proconfig,has_function_privilege('public',p.oid,'EXECUTE') AS public_execute FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND (p.proname LIKE 'korus_login_%' OR p.proname='korus_auth_login_limitado')",
    );
    expect(
      functions.rows.every(
        (r) =>
          !r.public_execute &&
          r.proconfig.includes('search_path=pg_catalog, pg_temp'),
      ),
    ).toBe(true);
    const owners =
      await admin.query(`SELECT DISTINCT r.rolname,r.rolsuper,r.rolbypassrls
      FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND (p.proname LIKE 'korus_login_%' OR p.proname='korus_auth_login_limitado')`);
    expect(owners.rows).toEqual([
      { rolname: 'korus_migrator', rolsuper: false, rolbypassrls: false },
    ]);
    expect((await runtime.query('SELECT * FROM public.produtos')).rows).toEqual(
      [],
    );
    await admit(email);
    const rows = JSON.stringify(await counters());
    expect(rows).not.toContain(email);
    expect(rows).not.toContain('192.0.2.1');
    expect(rows).not.toContain(secret);
    const metrics = app.get(LoginTelemetry);
    metrics.record('admitted');
    metrics.record('latency', 2);
    await metrics.flush();
    const telemetry = JSON.stringify(
      (await admin.query('SELECT * FROM public.login_telemetria')).rows,
    );
    expect(telemetry).not.toContain(email);
    expect(telemetry).not.toContain(bffSecret);
    expect(telemetry).not.toContain(keys(email)[0]!);
  });
  it('expurgo não interfere em admissão e reset concorrentes que disputam as mesmas chaves', async () => {
    const receipt = (await admit(email)).receipt!;
    await admin.query(
      "UPDATE public.login_limites SET inicio=clock_timestamp()-interval '3 days',expira_em=clock_timestamp()-interval '2 days'",
    );
    const before = await counters();
    const blocker = await admin.connect();
    await blocker.query('BEGIN');
    for (const id of (
      await blocker.query(
        `SELECT public.korus_login_lock_id(n::integer,k) AS id
      FROM unnest($1::text[]) WITH ORDINALITY AS v(k,n) ORDER BY 1`,
        [keys(email)],
      )
    ).rows) {
      await blocker.query('SELECT pg_advisory_xact_lock($1::bigint)', [id.id]);
    }
    const admission = admit(email),
      success = finish(receipt);
    try {
      await vi.waitFor(
        async () => {
          const result = await runtime.query(
            "SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename='korus_runtime' AND wait_event_type='Lock' AND (query LIKE '%korus_login_admitir%' OR query LIKE '%korus_auth_login_limitado%')",
          );
          expect(result.rows[0].n).toBe(2);
        },
        { timeout: 3000, interval: 10 },
      );
      const purged = await runtime.query(
        'SELECT public.korus_login_expurgar(500) AS result',
      );
      expect(purged.rows[0].result.counters).toBe(0);
      expect(await counters()).toEqual(before);
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
    }
    expect((await admission).receipt).toBeTruthy();
    expect((await success).rowCount).toBe(1);
    expect((await counters()).every((r) => r.admissoes === 1)).toBe(true);
  });
  it('continua backlog maior que um lote após progresso parcial entre duas instâncias e preserva ativos', async () => {
    await admit('active@test');
    const active = await counters();
    await admin.query(`INSERT INTO public.login_limites(dimensao,chave,geracao,inicio,expira_em,sequencia,reset_ate,admissoes)
      SELECT 3,md5('purge-'||n)||md5('key-'||n),gen_random_uuid(),
        clock_timestamp()-interval '4 days',clock_timestamp()-interval '2 days',1,0,1
      FROM generate_series(1,1251) n`);
    const blocker = await admin.connect();
    await blocker.query('BEGIN');
    const key = (
      await blocker.query(`SELECT chave FROM public.login_limites
      WHERE expira_em<clock_timestamp()-interval '24 hours' ORDER BY expira_em,dimensao,chave LIMIT 1`)
    ).rows[0].chave;
    await blocker.query(
      'SELECT pg_advisory_xact_lock(public.korus_login_lock_id(3,$1))',
      [key],
    );
    const results: LoginPurgeResult[] = [];
    let arrivals = 0;
    let releaseGate!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    let released = false;
    try {
      for (const application of [app, second]) {
        const repository = application.get(LoginRateLimitRepository);
        const actual = repository.purge.bind(repository);
        let first = true;
        vi.spyOn(repository, 'purge').mockImplementation(async () => {
          const result = await actual();
          results.push(result);
          if (first) {
            first = false;
            arrivals++;
            if (arrivals === 2) {
              await blocker.query('ROLLBACK');
              released = true;
              releaseGate();
            }
            await gate;
          }
          return result;
        });
      }
      await Promise.all([
        app.get(LoginTelemetry).purge(),
        second.get(LoginTelemetry).purge(),
      ]);
      expect(
        results.some(
          (r) =>
            r.counters > 0 && r.counters < 500 && r.remaining && r.contended,
        ),
      ).toBe(true);
      expect(results.reduce((n, r) => n + r.counters, 0)).toBe(1251);
      expect(
        results.every(
          (r) => r.counters <= 500 && r.receipts <= 500 && r.telemetry <= 500,
        ),
      ).toBe(true);
      expect(results.length).toBeLessThanOrEqual(40);
      expect(await counters()).toEqual(active);
      expect(results.some((r) => !r.remaining)).toBe(true);
    } finally {
      if (!released) await blocker.query('ROLLBACK');
      releaseGate();
      blocker.release();
    }
  });

  it('respeita vinte lotes reais por ciclo e retoma o backlog sem remover ativos', async () => {
    await admit('active@test');
    const active = await counters();
    await admin.query(`INSERT INTO public.login_limites(dimensao,chave,geracao,inicio,expira_em,sequencia,reset_ate,admissoes)
      SELECT 3,md5('budget-'||n)||md5('key-'||n),gen_random_uuid(),
        clock_timestamp()-interval '4 days',clock_timestamp()-interval '2 days',1,0,1
      FROM generate_series(1,10001) n`);
    const repository = app.get(LoginRateLimitRepository);
    const purge = vi.spyOn(repository, 'purge');
    await app.get(LoginTelemetry).purge();
    expect(purge).toHaveBeenCalledTimes(20);
    expect((await counters()).length).toBe(active.length + 1);
    expect((await purge.mock.results[19]!.value).remaining).toBe(true);
    await app.get(LoginTelemetry).purge();
    expect(purge).toHaveBeenCalledTimes(21);
    expect(await counters()).toEqual(active);
  });

  it('mede latência, contenção real, conexões, crescimento e expurgo em ambiente descartável', async () => {
    const sequential: number[] = [];
    for (let i = 0; i < 20; i++) {
      const begin = performance.now();
      expect(
        (await admit(`sequential${i}@test`, `203.0.113.${i + 1}`)).receipt,
      ).toBeTruthy();
      sequential.push(performance.now() - begin);
    }
    sequential.sort((a, b) => a - b);
    await admin.query('TRUNCATE public.login_limites,public.login_admissoes');
    const samples: number[] = [];
    const startCpu = process.cpuUsage();
    const start = performance.now();
    const results = await Promise.all(
      Array.from({ length: 100 }, async (_, i) => {
        const t = performance.now();
        const result = await admit(`load${i}@test`, `198.51.100.${i + 1}`);
        samples.push(performance.now() - t);
        return result;
      }),
    );
    expect(results.every((r) => r.receipt)).toBe(true);
    const size = (
      await runtime.query('SELECT public.korus_login_expurgar(500) AS result')
    ).rows[0].result;
    const connection = (
      await admin.query(
        'SELECT count(*)::int AS connections FROM pg_stat_activity WHERE datname=current_database()',
      )
    ).rows[0];
    const blocker = await admin.connect();
    await blocker.query('BEGIN');
    await blocker.query(
      'SELECT pg_advisory_xact_lock(public.korus_login_lock_id(3,$1))',
      [keys('locked@test')[2]],
    );
    const waiting = admit('locked@test');
    let waitingPids = 0;
    const deadline = Date.now() + 3000;
    try {
      while (Date.now() < deadline) {
        waitingPids = (
          await runtime.query(
            "SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename='korus_runtime' AND wait_event_type='Lock' AND query LIKE '%korus_login_admitir%'",
          )
        ).rows[0].n;
        if (waitingPids) break;
        await new Promise((r) => setTimeout(r, 10));
      }
      expect(waitingPids).toBeGreaterThan(0);
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
    }
    expect((await waiting).receipt).toBeTruthy();
    await admin.query(
      "UPDATE public.login_limites SET inicio=clock_timestamp()-interval '3 days',expira_em=clock_timestamp()-interval '2 days'",
    );
    const purgeStart = performance.now();
    const purged = (
      await runtime.query('SELECT public.korus_login_expurgar(500) AS result')
    ).rows[0].result;
    const cpu = process.cpuUsage(startCpu);
    samples.sort((a, b) => a - b);
    process.stdout.write(
      'LOGIN_BENCHMARK ' +
        JSON.stringify({
          admissions: 100,
          concurrent: 100,
          poolMax: 12,
          sequentialSamples: 20,
          sequentialP50Ms: sequential[9],
          sequentialP95Ms: sequential[18],
          totalMs: performance.now() - start,
          p50Ms: samples[49],
          p95Ms: samples[94],
          maxMs: samples[99],
          storageBytes: size.bytes,
          counters: 300,
          receipts: 100,
          connections: connection.connections,
          observedWaitingPids: waitingPids,
          nodeCpuUserMs: cpu.user / 1000,
          nodeCpuSystemMs: cpu.system / 1000,
          purgedCounters: purged.counters,
          purgeMs: performance.now() - purgeStart,
        }) +
        '\n',
    );
    expect(purged.counters).toBe(303);
  });
});
