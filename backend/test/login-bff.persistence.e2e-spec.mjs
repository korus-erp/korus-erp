import { createServer } from 'node:http';
import { once } from 'node:events';
import { Pool } from 'pg';
import { Test } from '@nestjs/testing';
import { APP_FILTER } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { AuthModule } from '../src/auth/auth.module.js';
import { AuthConfig } from '../src/auth/auth.config.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import { LoginTelemetry } from '../src/auth/login-telemetry.js';
import { configureAuthHttp } from '../src/auth/auth-http.js';
import { ApplicationExceptionFilter } from '../src/common/errors/application-exception.filter.js';
import { relayLogin } from '../../frontend/src/features/session/services/login-relay.ts';

// Real relay + real HTTP transport + real SQL. The small HTTP harness models a
// local authenticated ingress; it does not claim to validate a Vercel deployment.
describe('login: relay BFF → HTTP Fastify → PostgreSQL real', () => {
  let app, ingress, admin, baseUrl, bffUrl;
  let upstreamCalls = 0;
  const env = {
    NODE_ENV: 'test',
    BFF_IP_SOURCE: 'local-proxy',
    BFF_PROXY_SECRET: process.env.BFF_PROXY_SECRET,
  };
  beforeAll(async () => {
    admin = new Pool({
      connectionString: process.env.TEST_MIGRATION_DATABASE_URL,
    });
    ingress = createServer(async (incoming, outgoing) => {
      try {
        const chunks = [];
        for await (const chunk of incoming) chunks.push(chunk);
        const headers = new Headers();
        for (const [name, value] of Object.entries(incoming.headers))
          if (typeof value === 'string') headers.set(name, value);
        headers.set('x-korus-local-ip', incoming.socket.remoteAddress);
        headers.set('x-korus-local-secret', env.BFF_PROXY_SECRET);
        const request = new Request(bffUrl + '/api/auth/login', {
          method: 'POST',
          headers,
          body: Buffer.concat(chunks),
        });
        const result = await relayLogin(
          request,
          baseUrl,
          async (...args) => {
            upstreamCalls++;
            return fetch(...args);
          },
          5000,
          env,
        );
        outgoing.writeHead(result.status, Object.fromEntries(result.headers));
        outgoing.end(Buffer.from(await result.arrayBuffer()));
      } catch {
        outgoing.writeHead(500);
        outgoing.end();
      }
    });
    ingress.listen(0, '127.0.0.1');
    await once(ingress, 'listening');
    bffUrl = `http://127.0.0.1:${ingress.address().port}`;
    const module = await Test.createTestingModule({
      imports: [AuthModule],
      providers: [
        { provide: APP_FILTER, useClass: ApplicationExceptionFilter },
      ],
    })
      .overrideProvider(DatabaseConfig)
      .useValue({ url: process.env.TEST_DATABASE_URL })
      .overrideProvider(AuthConfig)
      .useValue(new AuthConfig({ AUTH_TRUSTED_ORIGINS: bffUrl }))
      .compile();
    app = module.createNestApplication(new FastifyAdapter(), { logger: false });
    await configureAuthHttp(app, app.get(AuthConfig));
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });
  beforeEach(async () => {
    await app.get(LoginTelemetry).flush();
    await admin.query(
      'TRUNCATE public.login_limites,public.login_admissoes,public.login_telemetria',
    );
    upstreamCalls = 0;
  });
  afterAll(async () => {
    ingress?.close();
    await app?.close();
    await admin?.end();
  });
  const attempt = (bff = true, headers = {}) =>
    fetch(
      (bff ? bffUrl : baseUrl) + (bff ? '/api/auth/login' : '/auth/login'),
      {
        method: 'POST',
        headers: {
          origin: bffUrl,
          'content-type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          email: 'missing@bff.test',
          senha: 'SenhaInvalida123',
        }),
      },
    );
  it('API direta/BFF convergem ao mesmo IP; 429, prazo, envelope e no-store atravessam o relay', async () => {
    for (let i = 0; i < 5; i++)
      expect(
        (
          await attempt(i % 2 === 0, {
            'x-forwarded-for': `203.0.113.${i}`,
            'x-real-ip': '203.0.113.1',
            'x-korus-client-ip': 'atacante',
            'x-korus-bff-secret': 'atacante',
          })
        ).status,
      ).toBe(i % 2 === 0 ? 401 : 403);
    // Direct clients claiming to be the BFF correctly get 403, without admission.
    for (let i = 0; i < 2; i++)
      expect(
        (await attempt(false, { 'x-forwarded-for': '203.0.113.2' })).status,
      ).toBe(401);
    for (const bff of [true, false]) {
      const result = await attempt(bff);
      expect(result.status).toBe(429);
      expect(result.headers.get('retry-after')).toBe('300');
      expect(result.headers.get('cache-control')).toBe('no-store');
      expect(result.headers.get('set-cookie')).toBeNull();
      expect(await result.json()).toMatchObject({
        statusCode: 429,
        code: 'VALIDATION',
        requestId: expect.any(String),
        message: 'Muitas tentativas de acesso. Tente novamente mais tarde.',
      });
    }
    expect(upstreamCalls).toBe(4);
    const rows = (
      await admin.query(
        'SELECT dimensao,admissoes FROM public.login_limites ORDER BY dimensao',
      )
    ).rows;
    expect(rows).toEqual([
      { dimensao: 1, admissoes: 5 },
      { dimensao: 2, admissoes: 5 },
      { dimensao: 3, admissoes: 5 },
    ]);
  });
  it('falha real da admissão retorna 503/Retry-After sem cookie e sem vazar erro pelo relay', async () => {
    await admin.query(
      'ALTER FUNCTION public.korus_login_admitir(text[],integer[],integer[]) RENAME TO test_unavailable_login',
    );
    try {
      const result = await attempt();
      expect(result.status).toBe(503);
      expect(result.headers.get('retry-after')).toBe('30');
      expect(result.headers.get('cache-control')).toBe('no-store');
      expect(result.headers.get('set-cookie')).toBeNull();
      const body = await result.text();
      expect(body).not.toContain('test_unavailable');
      expect(body).not.toContain(env.BFF_PROXY_SECRET);
      expect(upstreamCalls).toBe(1);
    } finally {
      await admin.query(
        'ALTER FUNCTION public.test_unavailable_login(text[],integer[],integer[]) RENAME TO korus_login_admitir',
      );
    }
  });
});
