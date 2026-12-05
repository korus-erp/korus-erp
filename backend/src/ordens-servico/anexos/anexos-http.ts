import multipart from '@fastify/multipart';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ObjectStorage } from '../../infraestrutura/object-storage.js';
import { limites } from './arquivo.js';
import { HttpException, Logger } from '@nestjs/common';
import { httpErrorResponse } from '../../common/errors/http-error-response.js';

export async function configurarAnexosHttp(app: NestFastifyApplication) {
  const server = app.getHttpAdapter().getInstance();
  const enabled = app.get(ObjectStorage).enabled;
  const logger = new Logger('AnexosSeguranca');
  const base =
    '/empresas/:empresaId/filiais/:filialId/ordens-servico/:osId/anexos';
  server.addHook('onRequest', async (req, reply) => {
    const route = req.routeOptions.url;
    if (route === base || route?.startsWith(base + '/'))
      reply.header('Cache-Control', 'private, no-store, max-age=0');
    if ((route === base || route?.startsWith(base + '/')) && !enabled)
      return reply
        .code(503)
        .send(httpErrorResponse(new HttpException('', 503), req.id));
    if (
      /^multipart\/form-data\b/i.test(req.headers['content-type'] ?? '') &&
      (route !== base || req.method !== 'POST')
    )
      return reply
        .code(415)
        .send(httpErrorResponse(new HttpException('', 415), req.id));
  });
  server.addHook('onResponse', async (req, reply) => {
    const route = req.routeOptions.url;
    if (
      (route === base || route?.startsWith(base + '/')) &&
      [400, 401, 403, 404, 405, 413, 416, 429].includes(reply.statusCode)
    )
      logger.warn({
        evento: 'ANEXO_ACESSO_RECUSADO',
        requestId: req.id,
        statusCode: reply.statusCode,
        metodo: req.method,
      });
  });
  if (app.get(ObjectStorage).enabled)
    await app.register(multipart, { limits: limites });
}
