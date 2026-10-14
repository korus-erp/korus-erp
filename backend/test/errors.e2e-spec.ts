import {
  BadRequestException,
  Controller,
  Get,
  HttpException,
  Logger,
  Param,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { AppModule } from '../src/app.module.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import { PrismaService } from '../src/database/prisma.service.js';
import {
  ApplicationError,
  type ErrorCategory,
} from '../src/common/errors/application-error.js';
import { configureAuthHttp } from '../src/auth/auth-http.js';
import { AuthConfig } from '../src/auth/auth.config.js';
import { InvalidAuthorizationContextError } from '../src/database/transaction-executors.js';

const sensitive =
  'SELECT senha_hash FROM usuarios; Prisma PostgreSQL token=secret cookie=secret';

function expectUsefulSanitizedDiagnostic(
  value: unknown,
  exceptionType: string,
): void {
  expect(value).toEqual(expect.any(String));
  const lines = String(value).split('\n');
  expect(lines[0]).toBe(exceptionType);
  const locations = lines.slice(1);
  expect(locations.length).toBeGreaterThan(0);
  for (const location of locations) {
    expect(location).toMatch(
      /^ {4}at (?:file:\/\/\/|[A-Za-z]:[\\/]|\/|node:)(?:[A-Za-z0-9_./\\:@+ -]|%20)+:\d+:\d+$/,
    );
  }
  expect(
    locations.some(
      (location) =>
        !location.startsWith('    at node:') &&
        !/[\\/]node_modules[\\/]/.test(location),
    ),
  ).toBe(true);
}

@Controller('error-probe')
class ErrorProbeController {
  @Get('known/:category')
  known(@Param('category') category: ErrorCategory) {
    throw new ApplicationError(category, sensitive);
  }

  @Get('unexpected')
  unexpected() {
    throw Object.assign(
      new Error(`${sensitive}\n    at SELECT secret\n${sensitive}`),
      {
        code: 'P2002',
        meta: { sql: sensitive },
      },
    );
  }

  @Get('unexpected-type')
  unexpectedType() {
    throw new TypeError(sensitive);
  }

  @Get('unsafe-name')
  unsafeName() {
    throw Object.assign(new Error(sensitive), { name: sensitive });
  }

  @Get('empty-message')
  emptyMessage() {
    throw new Error();
  }

  @Get('non-error')
  nonError() {
    throw { message: sensitive, stack: sensitive, meta: { sql: sensitive } };
  }

  @Get('http/:status')
  http(@Param('status') status: string) {
    throw new HttpException(
      { message: sensitive, stack: sensitive },
      Number(status),
    );
  }

  @Get('validation')
  validation() {
    throw new BadRequestException([sensitive]);
  }

  @Get('stale-authorization')
  staleAuthorization() {
    throw new InvalidAuthorizationContextError();
  }
}

describe('contrato global de erros NestJS/Fastify', () => {
  let app: NestFastifyApplication;
  const log = vi
    .spyOn(Logger.prototype, 'error')
    .mockImplementation(() => undefined);

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ErrorProbeController],
    })
      .overrideProvider(DatabaseConfig)
      .useValue({ url: 'postgresql://korus_runtime:unused@localhost/test' })
      .overrideProvider(PrismaService)
      .useValue({ onModuleInit: vi.fn(), onModuleDestroy: vi.fn() })
      .compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    await configureAuthHttp(
      app,
      new AuthConfig({ AUTH_TRUSTED_ORIGINS: 'http://localhost:3001' }),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app?.close();
    log.mockRestore();
  });
  beforeEach(() => log.mockClear());

  it.each([
    ['VALIDATION', 400],
    ['NOT_FOUND', 404],
    ['AUTHENTICATION', 401],
    ['AUTHORIZATION', 403],
    ['CONFLICT', 409],
    ['INTERNAL', 500],
  ] as const)(
    '%s retorna HTTP %i sem serializar a exceção',
    async (code, statusCode) => {
      const response = await app.inject(`/error-probe/known/${code}`);
      expect(response.statusCode).toBe(statusCode);
      expect(response.json()).toEqual({
        code,
        statusCode,
        message: expect.any(String),
        requestId: expect.any(String),
      });
      expect(response.body).not.toContain(sensitive);
      if (code !== 'INTERNAL') expect(log).not.toHaveBeenCalled();
      else
        expect(log).toHaveBeenCalledWith(
          expect.objectContaining({ result: 'INTERNAL' }),
          undefined,
        );
    },
  );

  it('erro inesperado de unicidade não vira conflito de negócio e gera log seguro correlacionado', async () => {
    const response = await app.inject('/error-probe/unexpected?token=secret');
    expect(response.statusCode).toBe(500);
    expect(response.json().code).toBe('INTERNAL');
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: response.json().requestId,
        operation: '/error-probe/unexpected',
        method: 'GET',
        statusCode: 500,
        result: 'INTERNAL',
        exceptionType: 'Error',
      }),
      expect.any(String),
    );
    expectUsefulSanitizedDiagnostic(log.mock.calls[0]?.[1], 'Error');
    expect(response.json()).not.toHaveProperty('stack');
    expect(response.json()).not.toHaveProperty('trace');
    expect(response.body).not.toContain('errors.e2e-spec.ts');
    const serialized = response.body + JSON.stringify(log.mock.calls);
    for (const field of [
      'secret',
      'Prisma',
      'PostgreSQL',
      'SELECT',
      'senha_hash',
      'stack',
      'P2002',
    ]) {
      expect(serialized).not.toContain(field);
    }
  });

  it.each([
    ['unexpected-type', 'TypeError'],
    ['unsafe-name', 'Error'],
    ['empty-message', 'Error'],
  ])(
    'diagnostica %s sem expor o tipo ou o trace ao cliente',
    async (route, exceptionType) => {
      const response = await app.inject(`/error-probe/${route}`);
      expect(response.statusCode).toBe(500);
      expect(response.json()).toEqual({
        statusCode: 500,
        code: 'INTERNAL',
        message: 'Não foi possível concluir a operação.',
        requestId: expect.any(String),
      });
      expect(log).toHaveBeenCalledWith(
        expect.objectContaining({ exceptionType, result: 'INTERNAL' }),
        expect.any(String),
      );
      expectUsefulSanitizedDiagnostic(log.mock.calls[0]?.[1], exceptionType);
      expect(JSON.stringify(log.mock.calls)).not.toContain(sensitive);
    },
  );

  it('não serializa objetos lançados que não sejam Error', async () => {
    const response = await app.inject('/error-probe/non-error');
    expect(response.statusCode).toBe(500);
    expect(response.json().code).toBe('INTERNAL');
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ result: 'INTERNAL' }),
      undefined,
    );
    expect(response.json()).not.toHaveProperty('stack');
    expect(response.body + JSON.stringify(log.mock.calls)).not.toContain(
      sensitive,
    );
  });

  it.each([
    [400, 'VALIDATION'],
    [401, 'AUTHENTICATION'],
    [403, 'AUTHORIZATION'],
    [404, 'NOT_FOUND'],
    [409, 'CONFLICT'],
    [422, 'VALIDATION'],
    [429, 'VALIDATION'],
    [503, 'INTERNAL'],
  ])(
    'preserva HTTP %i de exceções Nest sem repassar seu conteúdo',
    async (status, code) => {
      const response = await app.inject(`/error-probe/http/${status}`);
      expect(response.statusCode).toBe(status);
      expect(response.json().code).toBe(code);
      expect(response.body).not.toContain(sensitive);
    },
  );

  it.each([
    ['/error-probe/validation', 400, 'VALIDATION'],
    ['/error-probe/stale-authorization', 403, 'AUTHORIZATION'],
    ['/route-not-found?token=secret', 404, 'NOT_FOUND'],
  ])('padroniza %s', async (url, status, code) => {
    const response = await app.inject(String(url));
    expect(response.statusCode).toBe(status);
    expect(response.json().code).toBe(code);
    expect(response.body).not.toContain('secret');
  });

  it('usa o mesmo formato na rejeição CSRF anterior ao controller', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: {},
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({
      statusCode: 403,
      code: 'AUTHORIZATION',
      message: 'Operação não permitida.',
      requestId: expect.any(String),
    });
  });

  it('normaliza JSON malformado rejeitado pelo Fastify', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: {
        origin: 'http://localhost:3001',
        'content-type': 'application/json',
      },
      payload: '{"senha":secret',
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().code).toBe('VALIDATION');
    expect(response.body).not.toContain('secret');
  });
});
