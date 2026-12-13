import { randomBytes } from 'node:crypto';
import { ForbiddenException } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { canonicalIp } from './login-ip.js';
import { LoginOrigin } from './login-origin.js';
import { LoginRateLimitConfig } from './login-rate-limit.config.js';
import {
  LoginRateLimitService,
  loginKeys,
} from './login-rate-limit.service.js';
import { LoginTelemetry } from './login-telemetry.js';
import { AuthService } from './auth.service.js';
import { PrismaAuthRepository } from './prisma-auth.repository.js';
import type {
  GlobalTransactionExecutor,
  TenantTransactionExecutor,
} from '../database/transaction-executors.js';
import * as passwords from '../identidades/domain/senha.js';
import {
  LoginLimitedException,
  LoginUnavailableException,
} from '../common/errors/login-error.js';
import { httpErrorResponse } from '../common/errors/http-error-response.js';

const secrets = {
  LOGIN_RATE_LIMIT_HMAC_SECRET: randomBytes(32).toString('hex'),
  BFF_PROXY_SECRET: randomBytes(32).toString('hex'),
};
const config = new LoginRateLimitConfig(secrets);

function request(
  headers: Record<string, string | string[]> = {},
  peer = '192.0.2.1',
  protocol = 'http',
) {
  return {
    headers,
    socket: { remoteAddress: peer },
    protocol,
    raw: {
      rawHeaders: Object.entries(headers).flatMap(([k, v]) =>
        Array.isArray(v) ? v.flatMap((s) => [k, s]) : [k, v],
      ),
    },
  } as unknown as FastifyRequest;
}

describe('origem confiável e configuração do login', () => {
  it.each([
    ['192.0.2.1', '192.0.2.1'],
    ['::ffff:192.0.2.1', '192.0.2.1'],
    ['0:0:0:0:0:ffff:c000:201', '192.0.2.1'],
    ['2001:0DB8:0000:0:0:0:0:1', '2001:db8::1'],
    ['::1', '::1'],
  ])('canonicaliza %s', (input, expected) =>
    expect(canonicalIp(input)).toBe(expected),
  );
  it.each([
    undefined,
    '',
    ' 192.0.2.1',
    '192.0.2.1:80',
    '[::1]',
    'fe80::1%eth0',
    '1.2.3.4,5.6.7.8',
    '010.0.0.1',
    'host',
  ])('recusa IP ambíguo %s', (value) =>
    expect(canonicalIp(value)).toBeUndefined(),
  );
  it('aplica exatamente os padrões e exige configuração privada válida', () => {
    expect(config.limits).toEqual([60, 10, 5]);
    expect(config.windows).toEqual([300, 900, 300]);
    for (const overrides of [
      { LOGIN_RATE_LIMIT_HMAC_SECRET: '' },
      { BFF_PROXY_SECRET: secrets.LOGIN_RATE_LIMIT_HMAC_SECRET },
      { LOGIN_RATE_LIMIT_IP_ATTEMPTS: '0' },
      { LOGIN_RATE_LIMIT_PAIR_ATTEMPTS: '-1' },
      { LOGIN_RATE_LIMIT_ACCOUNT_ATTEMPTS: '1.5' },
      { LOGIN_RATE_LIMIT_ACCOUNT_WINDOW_SECONDS: '86401' },
      { LOGIN_RATE_LIMIT_IP_WINDOW_SECONDS: 'Infinity' },
      { AUTH_TRUSTED_PROXIES: '*' },
      { AUTH_TRUSTED_PROXIES: '127.0.0.0/8' },
      { NODE_ENV: 'production' },
    ])
      expect(
        () => new LoginRateLimitConfig({ ...secrets, ...overrides }),
      ).toThrow();
    expect(
      new LoginRateLimitConfig({
        ...secrets,
        LOGIN_RATE_LIMIT_PAIR_ATTEMPTS: '2',
      }).limits[2],
    ).toBe(2);
  });
  it('ignora XFF, real IP, ingress forjado e outros cabeçalhos em conexão direta', () => {
    expect(
      new LoginOrigin(config).resolve(
        request({
          'x-forwarded-for': '203.0.113.1',
          'x-real-ip': '203.0.113.2',
          'x-korus-ingress-ip': '203.0.113.3',
          'x-vercel-forwarded-for': '203.0.113.4',
        }),
      ),
    ).toBe('192.0.2.1');
  });
  it('autentica BFF antes de confiar no IP e recusa duplicatas/listas', () => {
    const origin = new LoginOrigin(config);
    const valid = {
      'x-korus-bff': '1',
      'x-korus-bff-secret': secrets.BFF_PROXY_SECRET,
      'x-korus-client-ip': '::ffff:192.0.2.1',
    };
    expect(origin.resolve(request(valid))).toBe('192.0.2.1');
    for (const headers of [
      { 'x-korus-bff': '1' },
      { ...valid, 'x-korus-bff-secret': 'wrong' },
      {
        ...valid,
        'x-korus-bff-secret': [
          secrets.BFF_PROXY_SECRET,
          secrets.BFF_PROXY_SECRET,
        ],
      },
      { ...valid, 'x-korus-bff': '1, 1' },
    ])
      expect(() => origin.resolve(request(headers))).toThrow(
        ForbiddenException,
      );
    for (const ip of ['bad', '192.0.2.1, 192.0.2.2', '192.0.2.1:80'])
      expect(() =>
        origin.resolve(request({ ...valid, 'x-korus-client-ip': ip })),
      ).toThrow(LoginUnavailableException);
    const duplicateIp = request(valid);
    duplicateIp.raw.rawHeaders.push('X-Korus-Client-Ip', '192.0.2.2');
    expect(() => origin.resolve(duplicateIp)).toThrow(
      LoginUnavailableException,
    );
    const zeroSecretConfig = new LoginRateLimitConfig({
      ...secrets,
      BFF_PROXY_SECRET: '00'.repeat(32),
    });
    expect(() =>
      new LoginOrigin(zeroSecretConfig).resolve(
        request({
          ...valid,
          'x-korus-bff-secret': 'malformado',
        }),
      ),
    ).toThrow(ForbiddenException);
  });
  it('exige peer autorizado e HTTPS em produção, sem trustProxy genérico', () => {
    const production = new LoginRateLimitConfig({
      ...secrets,
      NODE_ENV: 'production',
      AUTH_TRUSTED_PROXIES: '127.0.0.1',
    });
    const origin = new LoginOrigin(production);
    expect(production.trustProxy('::ffff:127.0.0.1', 0)).toBe(true);
    expect(production.trustProxy('127.0.0.1', 1)).toBe(false);
    expect(production.trustProxy('203.0.113.1', 0)).toBe(false);
    expect(
      origin.resolve(
        request({ 'x-korus-ingress-ip': '192.0.2.1' }, '127.0.0.1', 'https'),
      ),
    ).toBe('192.0.2.1');
    expect(() => origin.resolve(request({}, '127.0.0.1', 'https'))).toThrow(
      LoginUnavailableException,
    );
    expect(() => origin.resolve(request({}, '192.0.2.1', 'https'))).toThrow(
      LoginUnavailableException,
    );
    const bff = {
      'x-korus-bff': '1',
      'x-korus-bff-secret': secrets.BFF_PROXY_SECRET,
      'x-korus-client-ip': '192.0.2.1',
    };
    expect(() => origin.resolve(request(bff, '127.0.0.1', 'http'))).toThrow(
      LoginUnavailableException,
    );
  });
  it('mantém proteção habilitada por padrão e aceita LOGIN_RATE_LIMIT_ENABLED=false somente em desenvolvimento local isolado', () => {
    expect(config.enabled).toBe(true);
    expect(
      new LoginRateLimitConfig({ ...secrets, LOGIN_RATE_LIMIT_ENABLED: 'true' })
        .enabled,
    ).toBe(true);
    const localDevEnv: NodeJS.ProcessEnv = {
      NODE_ENV: 'development',
      LOGIN_RATE_LIMIT_ENABLED: 'false',
      DATABASE_URL:
        'postgresql://korus_runtime:dev-pass@localhost:5432/korus_dev',
      AUTH_TRUSTED_ORIGINS: 'http://localhost:3000, http://127.0.0.1:3000',
      KORUS_BACKEND_URL: 'http://127.0.0.1:3333',
      KORUS_PUBLIC_BACKEND_URL: 'http://127.0.0.1:3333',
      AUTH_COOKIE_SECURE: 'false',
      AUTH_TRUSTED_PROXIES: '',
      BFF_IP_SOURCE: '',
      BFF_IP_TOPOLOGY_VERIFIED: 'false',
    };
    const localConfig = new LoginRateLimitConfig(localDevEnv);
    expect(localConfig.enabled).toBe(false);
    expect(localConfig.hmacSecret.length).toBe(0);
    expect(localConfig.bffSecret.length).toBe(0);

    for (const invalid of [
      { ...secrets, LOGIN_RATE_LIMIT_ENABLED: '' },
      { ...secrets, LOGIN_RATE_LIMIT_ENABLED: '0' },
      { ...secrets, LOGIN_RATE_LIMIT_ENABLED: 'no' },
      { ...localDevEnv, NODE_ENV: 'production' },
      { ...localDevEnv, NODE_ENV: 'staging' },
      { ...localDevEnv, NODE_ENV: 'homologation' },
      { ...localDevEnv, VERCEL: '1' },
      { ...localDevEnv, VERCEL_ENV: 'preview' },
      { ...localDevEnv, AWS_EXECUTION_ENV: 'AWS_ECS_EC2' },
      { ...localDevEnv, KUBERNETES_SERVICE_HOST: '10.0.0.1' },
      { ...localDevEnv, AUTH_TRUSTED_PROXIES: '127.0.0.1' },
      { ...localDevEnv, AUTH_COOKIE_SECURE: 'true' },
      { ...localDevEnv, BFF_IP_SOURCE: 'vercel' },
      { ...localDevEnv, BFF_IP_SOURCE: 'local-proxy' },
      { ...localDevEnv, BFF_IP_TOPOLOGY_VERIFIED: 'true' },
      { ...localDevEnv, DATABASE_URL: '' },
      {
        ...localDevEnv,
        DATABASE_URL:
          'postgresql://korus_runtime:dev-pass@postgres:5432/korus_dev',
      },
      {
        ...localDevEnv,
        DATABASE_URL:
          'postgresql://korus_runtime:dev-pass@localhost:5432/korus_prod',
      },
      {
        ...localDevEnv,
        DATABASE_URL:
          'postgresql://korus_migrator:dev-pass@localhost:5432/korus_dev',
      },
      {
        ...localDevEnv,
        MIGRATION_DATABASE_URL:
          'postgresql://korus_migrator:dev-pass@db.remoto.test:5432/korus_dev',
      },
      { ...localDevEnv, AUTH_TRUSTED_ORIGINS: '' },
      { ...localDevEnv, AUTH_TRUSTED_ORIGINS: 'https://localhost:3000' },
      { ...localDevEnv, AUTH_TRUSTED_ORIGINS: 'http://192.168.1.10:3000' },
      { ...localDevEnv, KORUS_BACKEND_URL: 'https://api.korus.test' },
      { ...localDevEnv, KORUS_PUBLIC_BACKEND_URL: 'https://api.korus.test' },
      {
        ...localDevEnv,
        CONVITE_ACTIVATION_URL: 'https://app.korus.test/ativar',
      },
    ]) {
      expect(() => new LoginRateLimitConfig(invalid)).toThrow();
    }
  });
  it('modo local isolado não inventa IP, exige peer loopback e rejeita cabeçalhos BFF forjados', () => {
    const localConfig = new LoginRateLimitConfig({
      NODE_ENV: 'development',
      LOGIN_RATE_LIMIT_ENABLED: 'false',
      DATABASE_URL:
        'postgresql://korus_runtime:dev-pass@127.0.0.1:5432/korus_dev',
      AUTH_TRUSTED_ORIGINS: 'http://localhost:3000',
    });
    const origin = new LoginOrigin(localConfig);
    expect(
      origin.resolve(
        request(
          {
            'x-forwarded-for': '203.0.113.9',
            'x-real-ip': '203.0.113.8',
            'x-login-rate-limit-enabled': 'true',
          },
          '127.0.0.1',
        ),
      ),
    ).toBeNull();
    expect(origin.resolve(request({}, '::ffff:127.0.0.1'))).toBeNull();
    expect(origin.resolve(request({}, '::1'))).toBeNull();
    expect(() => origin.resolve(request({}, '192.0.2.1'))).toThrow(
      LoginUnavailableException,
    );
    const forgedHeaders: Array<Record<string, string>> = [
      { 'x-korus-bff': '1' },
      { 'x-korus-bff-secret': secrets.BFF_PROXY_SECRET },
      { 'x-korus-client-ip': '127.0.0.1' },
    ];
    for (const forged of forgedHeaders) {
      expect(() => origin.resolve(request(forged, '127.0.0.1'))).toThrow(
        ForbiddenException,
      );
    }
  });
});

describe('admissão antes do custo de autenticação', () => {
  const repository = { admit: vi.fn(), purge: vi.fn(), metrics: vi.fn() };
  const telemetry = new LoginTelemetry(repository);
  const limiter = new LoginRateLimitService(config, repository, telemetry);
  const authRepository = {
    credencial: vi.fn(),
    criarSessao: vi.fn(),
    validarSessao: vi.fn(),
    apresentacaoEmpresa: vi.fn(),
  };
  const auth = new AuthService(authRepository, limiter, telemetry);
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => vi.restoreAllMocks());
  it('HMAC usa trim exato, caixa e namespaces distintos com componentes inequívocos', () => {
    const keys = loginKeys(config.hmacSecret, ' Email@Test ', '192.0.2.1');
    expect(keys).toEqual(
      loginKeys(config.hmacSecret, 'Email@Test', '192.0.2.1'),
    );
    expect(keys).not.toEqual(
      loginKeys(config.hmacSecret, 'email@test', '192.0.2.1'),
    );
    expect(new Set(keys).size).toBe(3);
    expect(keys.every((k) => /^[a-f0-9]{64}$/.test(k))).toBe(true);
    expect(keys).not.toEqual(
      loginKeys(Buffer.alloc(32), 'Email@Test', '192.0.2.1'),
    );
    expect(loginKeys(config.hmacSecret, 'a|b', 'c')[2]).not.toBe(
      loginKeys(config.hmacSecret, 'b', 'c|a')[2],
    );
  });
  it('canonicaliza antes de derivar e reserva antes do lookup', async () => {
    repository.admit.mockResolvedValue({ receipt: 'recibo', retryAfter: 0 });
    authRepository.credencial.mockResolvedValue(null);
    await expect(
      auth.login(' Email@Test ', 'senha', '::ffff:192.0.2.1'),
    ).rejects.toThrow();
    expect(repository.admit).toHaveBeenCalledWith(
      loginKeys(config.hmacSecret, 'Email@Test', '192.0.2.1'),
      [60, 10, 5],
      [300, 900, 300],
    );
    expect(authRepository.credencial).toHaveBeenCalledWith('Email@Test');
    expect(repository.admit.mock.invocationCallOrder[0]).toBeLessThan(
      authRepository.credencial.mock.invocationCallOrder[0]!,
    );
  });
  it('429 não executa lookup, scrypt, criação ou revogação de sessão', async () => {
    const scrypt = vi.spyOn(passwords, 'verificarSenha');
    repository.admit.mockResolvedValue({ receipt: null, retryAfter: 901 });
    await expect(
      auth.login('a@test', 'segredo', '192.0.2.1'),
    ).rejects.toMatchObject({ retryAfter: 901 });
    expect(authRepository.credencial).not.toHaveBeenCalled();
    expect(scrypt).not.toHaveBeenCalled();
    expect(authRepository.criarSessao).not.toHaveBeenCalled();
    expect(authRepository.validarSessao).not.toHaveBeenCalled();
  });
  it('falha de persistência/commit fecha autenticação sem custo ou detalhes internos', async () => {
    const scrypt = vi.spyOn(passwords, 'verificarSenha');
    repository.admit.mockRejectedValue(new Error('SQL segredo email IP'));
    await expect(
      auth.login('a@test', 'segredo', '192.0.2.1'),
    ).rejects.toBeInstanceOf(LoginUnavailableException);
    expect(authRepository.credencial).not.toHaveBeenCalled();
    expect(scrypt).not.toHaveBeenCalled();
  });
  it('envelope público preserva neutralidade, sem dimensão nem contador', () => {
    expect(httpErrorResponse(new LoginLimitedException(300), 'id')).toEqual({
      statusCode: 429,
      code: 'VALIDATION',
      message: 'Muitas tentativas de acesso. Tente novamente mais tarde.',
      requestId: 'id',
    });
    expect(
      httpErrorResponse(new LoginUnavailableException(), 'id'),
    ).toMatchObject({ statusCode: 503, code: 'INTERNAL' });
  });
  it('telemetria agrega sem identificadores e recupera snapshot após falha', async () => {
    const repo = {
      admit: vi.fn(),
      purge: vi.fn(),
      metrics: vi
        .fn()
        .mockRejectedValueOnce(new Error())
        .mockResolvedValue(undefined),
    };
    const metrics = new LoginTelemetry(repo);
    metrics.record('admitted');
    metrics.record('latency', 1);
    metrics.record('latency', 3);
    await metrics.flush();
    metrics.record('admitted');
    await metrics.flush();
    expect(repo.metrics.mock.calls[1]![0]).toEqual(
      expect.arrayContaining([
        { event: 'admitted', count: 2, totalMs: 0, maxMs: 0 },
        { event: 'latency', count: 2, totalMs: 4, maxMs: 3 },
      ]),
    );
  });
  it('modo local isolado autentica sem admissão/HMAC, mas PrismaAuthRepository bloqueia recibo nulo quando habilitado', async () => {
    const localConfig = new LoginRateLimitConfig({
      NODE_ENV: 'development',
      LOGIN_RATE_LIMIT_ENABLED: 'false',
      DATABASE_URL:
        'postgresql://korus_runtime:dev-pass@localhost:5432/korus_dev',
      AUTH_TRUSTED_ORIGINS: 'http://localhost:3000',
    });
    const localLimiter = new LoginRateLimitService(
      localConfig,
      repository,
      telemetry,
    );
    const localAuth = new AuthService(authRepository, localLimiter, telemetry);
    const senhaHash = await passwords.criarHashDeSenha('SenhaLocal123');
    authRepository.credencial.mockResolvedValue({
      usuarioId: 'user-local',
      algoritmo: 'scrypt',
      senhaHash,
      versao: 'versao-1',
    });
    authRepository.criarSessao.mockResolvedValue({
      usuarioId: 'user-local',
      perfil: 'SUPER_ADMIN',
      empresaId: null,
      filialId: null,
    });

    const result = await localAuth.login(' dev@korus.local ', 'SenhaLocal123', null);
    expect(result.identidade.usuarioId).toBe('user-local');
    expect(result.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(repository.admit).not.toHaveBeenCalled();
    expect(authRepository.criarSessao).toHaveBeenCalledWith(
      { usuarioId: 'user-local', versao: 'versao-1' },
      expect.stringMatching(/^[0-9a-f]{64}$/),
      null,
    );
    expect(() =>
      loginKeys(localConfig.hmacSecret, 'dev@korus.local', '127.0.0.1'),
    ).toThrow();

    const execute = vi.fn();
    const protectedPrismaRepo = new PrismaAuthRepository(
      { execute } as unknown as GlobalTransactionExecutor,
      {} as unknown as TenantTransactionExecutor,
      config,
    );
    await expect(
      protectedPrismaRepo.criarSessao(
        { usuarioId: 'user-local', versao: 'versao-1' },
        '0'.repeat(64),
        null,
      ),
    ).rejects.toThrow();
    expect(execute).not.toHaveBeenCalled();
  });
});
