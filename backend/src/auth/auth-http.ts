import cookie from '@fastify/cookie';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { FastifyRequest } from 'fastify';
import { AuthConfig } from './auth.config.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { httpErrorResponse } from '../common/errors/http-error-response.js';

export { SESSION_COOKIE } from './session-cookie.js';
export function cookieOptions(
  config: AuthConfig,
  request: Pick<FastifyRequest, 'protocol'>,
) {
  return {
    httpOnly: true,
    secure: config.secure || request.protocol === 'https',
    sameSite: 'lax' as const,
    path: '/',
  };
}

export async function configureAuthHttp(
  app: NestFastifyApplication,
  config: AuthConfig,
): Promise<void> {
  await app.register(cookie);
  app.enableCors({
    origin: config.origins,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type'],
    exposedHeaders: ['Retry-After'],
  });
  app
    .getHttpAdapter()
    .getInstance()
    .addHook('onRequest', async (request, reply) => {
      if (
        /^\/empresas\/[^/]+\/(?:filiais\/[^/]+\/)?(?:vendas|clientes)(?:\/.*)?$/.test(
          request.url.split('?')[0] ?? '',
        )
      ) {
        reply.header('Cache-Control', 'no-store');
      }
      if (request.url.split('?')[0] === '/auth/login')
        reply.header('Cache-Control', 'no-store');
      if (request.url.split('?')[0].startsWith('/auth/minha-conta'))
        reply.header('Cache-Control', 'no-store');
      if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return;
      // Also protect login against login CSRF; no Origin means fail closed.
      const origin = request.headers.origin;
      if (!origin || !config.origins.includes(origin)) {
        return reply
          .code(403)
          .send(
            httpErrorResponse(
              new ApplicationError('AUTHORIZATION', 'Origem não permitida.'),
              request.id,
            ),
          );
      }
    });
}
