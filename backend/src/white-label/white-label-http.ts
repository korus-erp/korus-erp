import { UnsupportedMediaTypeException } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { limitesMidia } from './midia.js';

export function configurarWhiteLabelHttp(app: NestFastifyApplication) {
  app.getHttpAdapter().getInstance().addContentTypeParser(
    ['image/png', 'image/webp'],
    { parseAs: 'buffer', bodyLimit: limitesMidia.logo },
    (req, body, done) => {
      if (req.method !== 'PUT' || req.routeOptions.url !== '/super-admin/empresas/:id/white-label/rascunho/:tipo') {
        done(new UnsupportedMediaTypeException());
        return;
      }
      done(null, body);
    },
  );
}
