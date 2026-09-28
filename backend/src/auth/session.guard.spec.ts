import { Controller, Get, Module, Req, UseGuards } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { AuthModule } from './auth.module.js';
import { AuthService } from './auth.service.js';
import { AuthConfig } from './auth.config.js';
import { SessionGuard, type AuthenticatedRequest } from './session.guard.js';
import { configureAuthHttp } from './auth-http.js';
import { DatabaseConfig } from '../database/database-config.js';
import { PrismaService } from '../database/prisma.service.js';

@Controller('protected-probe')
@UseGuards(SessionGuard)
class ProtectedProbeController {
  @Get()
  read(@Req() request: AuthenticatedRequest) {
    return request.identidade;
  }
}
@Module({ imports: [AuthModule], controllers: [ProtectedProbeController] })
class ConsumerModule {}

describe('SessionGuard reutilizado por outro módulo', () => {
  it('injeta o serviço exportado e só fornece a identidade validada', async () => {
    const validar = vi
      .fn()
      .mockResolvedValue({
        usuarioId: 'id',
        perfil: 'SUPER_ADMIN',
        empresaId: null,
        filialId: null,
      });
    const module = await Test.createTestingModule({ imports: [ConsumerModule] })
      .overrideProvider(DatabaseConfig)
      .useValue({ url: 'postgresql://korus_runtime:unused@localhost/test' })
      .overrideProvider(PrismaService)
      .useValue({ onModuleInit: vi.fn(), onModuleDestroy: vi.fn() })
      .overrideProvider(AuthService)
      .useValue({ validar })
      .compile();
    const app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
      { logger: false },
    );
    try {
      await configureAuthHttp(app, new AuthConfig({}));
      await app.init();
      const response = await app.inject({
        method: 'GET',
        url: '/protected-probe',
        cookies: { korus_session: 'token-de-teste' },
      });
      expect(response.statusCode).toBe(200);
      expect(validar).toHaveBeenCalledWith('token-de-teste');
      expect(response.json().perfil).toBe('SUPER_ADMIN');
    } finally {
      await app.close();
    }
  });
});
