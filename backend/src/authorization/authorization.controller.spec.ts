import {
  Controller,
  Get,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import type { FastifyRequest } from 'fastify';
import type { IdentidadeAutenticada } from '../auth/auth.repository.js';
import { AuthService } from '../auth/auth.service.js';
import { SessionGuard } from '../auth/session.guard.js';
import type { TrustedEmpresaId } from '../database/transaction-executors.js';
import type {
  AuthorizationRequest,
  TenantAuthorizationContext,
} from './authorization-context.js';
import {
  RequireConsolidatedRead,
  RequireFilialAccess,
  RequireGlobalAccess,
} from './authorization.decorators.js';
import { AuthorizationRepository } from './authorization.repository.js';
import { ConsolidatedReadGuard } from './consolidated-read.guard.js';
import { EmpresaGuard } from './empresa.guard.js';
import { FilialGuard } from './filial.guard.js';
import { GlobalContextGuard } from './global-context.guard.js';
import { ProfileGuard } from './profile.guard.js';

@Controller('authorization/example')
class AuthorizationTestController {
  @Get('global')
  @RequireGlobalAccess()
  global(@Req() request: AuthorizationRequest) {
    return request.authorizationContext;
  }

  @Get('tenants/:empresaId/branches/:filialId')
  @RequireFilialAccess()
  filialRead(@Req() request: AuthorizationRequest) {
    return this.projectContext(request);
  }

  @Post('tenants/:empresaId/branches/:filialId')
  @RequireFilialAccess()
  filialWrite(@Req() request: AuthorizationRequest) {
    return this.projectContext(request);
  }

  @Get('tenants/:empresaId/branches')
  @RequireConsolidatedRead()
  consolidatedRead(@Req() request: AuthorizationRequest) {
    return this.projectContext(request);
  }

  @Post('tenants/:empresaId/branches')
  @RequireConsolidatedRead()
  consolidatedWrite(@Req() request: AuthorizationRequest) {
    return this.projectContext(request);
  }

  private projectContext(request: AuthorizationRequest) {
    const context = request.authorizationContext as TenantAuthorizationContext;
    return {
      ...context,
      persistenceEmpresaId: context.empresaId,
    };
  }
}

const EMPRESA_A = '11111111-1111-4111-8111-111111111111';
const EMPRESA_B = '22222222-2222-4222-8222-222222222222';
const FILIAL_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const FILIAL_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('autorização HTTP por perfil e escopo', () => {
  let app: NestFastifyApplication;
  const sessions = new Map<string, IdentidadeAutenticada>();
  const filialAtiva = vi.fn();
  const filiaisAtivas = vi.fn();

  beforeEach(async () => {
    sessions.clear();
    filialAtiva.mockReset();
    filiaisAtivas.mockReset().mockResolvedValue([FILIAL_A, FILIAL_B]);
    const validar = vi.fn(async (token: string | undefined) => {
      const identidade = token ? sessions.get(token) : undefined;
      if (!identidade) {
        throw new UnauthorizedException('Sessão inválida ou expirada.');
      }
      return identidade;
    });
    const module = await Test.createTestingModule({
      controllers: [AuthorizationTestController],
      providers: [
        SessionGuard,
        ProfileGuard,
        GlobalContextGuard,
        EmpresaGuard,
        FilialGuard,
        ConsolidatedReadGuard,
        { provide: AuthService, useValue: { validar } },
        {
          provide: AuthorizationRepository,
          useValue: { filialAtiva, filiaisAtivas },
        },
      ],
    }).compile();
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

  afterEach(() => app.close());

  function session(
    token: string,
    perfil: IdentidadeAutenticada['perfil'],
    empresaId: string | null,
    filialId: string | null,
  ) {
    sessions.set(token, {
      usuarioId: token,
      perfil,
      empresaId: empresaId as TrustedEmpresaId | null,
      filialId,
    });
    return { 'x-test-session': token };
  }

  it('rota global exige sessão de Super Admin', async () => {
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/authorization/example/global',
        })
      ).statusCode,
    ).toBe(401);

    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/authorization/example/global',
          headers: session('admin', 'ADMINISTRADOR', EMPRESA_A, null),
        })
      ).statusCode,
    ).toBe(403);

    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/authorization/example/global',
          headers: session('super', 'SUPER_ADMIN', null, null),
        })
      ).json(),
    ).toEqual({
      scope: 'GLOBAL',
      perfil: 'SUPER_ADMIN',
      usuarioId: 'super',
      state: { usuario: 'ATIVA', empresa: null, filial: null },
    });
  });

  it('administrador seleciona somente filial ativa da empresa da sessão', async () => {
    filialAtiva.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const headers = session('admin', 'ADMINISTRADOR', EMPRESA_A, null);

    const authorized = await app.inject({
      method: 'GET',
      url: `/authorization/example/tenants/${EMPRESA_A}/branches/${FILIAL_A}`,
      headers,
    });
    expect(authorized.statusCode).toBe(200);
    expect(authorized.json()).toMatchObject({
      scope: 'FILIAL',
      access: 'READ_WRITE',
      empresaId: EMPRESA_A,
      filialId: FILIAL_A,
      persistenceEmpresaId: EMPRESA_A,
    });
    expect(filialAtiva).toHaveBeenCalledWith(EMPRESA_A, FILIAL_A);

    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/authorization/example/tenants/${EMPRESA_B}/branches/${FILIAL_A}`,
          headers,
        })
      ).statusCode,
    ).toBe(403);
    expect(filialAtiva).toHaveBeenCalledTimes(1);

    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/authorization/example/tenants/${EMPRESA_A}/branches/invalida`,
          headers,
        })
      ).statusCode,
    ).toBe(403);
    expect(filialAtiva).toHaveBeenCalledTimes(1);

    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/authorization/example/tenants/${EMPRESA_A}/branches/${FILIAL_B}`,
          headers,
        })
      ).statusCode,
    ).toBe(403);
  });

  it('operacional permanece restrito à filial da sessão', async () => {
    const headers = session('operacional', 'OPERACIONAL', EMPRESA_A, FILIAL_A);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/authorization/example/tenants/${EMPRESA_A}/branches/${FILIAL_A}`,
          headers,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/authorization/example/tenants/${EMPRESA_A}/branches/${FILIAL_B}`,
          headers,
        })
      ).statusCode,
    ).toBe(403);
    expect(filialAtiva).not.toHaveBeenCalled();
  });

  it('Super Admin não recebe acesso operacional', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/authorization/example/tenants/${EMPRESA_A}/branches/${FILIAL_A}`,
      headers: session('super', 'SUPER_ADMIN', null, null),
    });
    expect(response.statusCode).toBe(403);
    expect(filialAtiva).not.toHaveBeenCalled();
  });

  it('contexto consolidado é exclusivo do administrador e somente leitura', async () => {
    const headers = session('admin', 'ADMINISTRADOR', EMPRESA_A, null);
    const read = await app.inject({
      method: 'GET',
      url: `/authorization/example/tenants/${EMPRESA_A}/branches`,
      headers,
    });
    expect(read.statusCode).toBe(200);
    expect(read.json()).toMatchObject({
      scope: 'CONSOLIDATED',
      access: 'READ_ONLY',
      empresaId: EMPRESA_A,
      filialId: null,
      activeFilialIds: [FILIAL_A, FILIAL_B],
    });
    expect(filiaisAtivas).toHaveBeenCalledWith(EMPRESA_A);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/authorization/example/tenants/${EMPRESA_A}/branches`,
          headers,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/authorization/example/tenants/${EMPRESA_A}/branches`,
          headers: session('operacional', 'OPERACIONAL', EMPRESA_A, FILIAL_A),
        })
      ).statusCode,
    ).toBe(403);
  });
});
