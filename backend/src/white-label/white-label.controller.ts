import {
  Body, Controller, Get, Header, HttpCode, Param, Patch, Post, Put, Query, Req, StreamableFile,
} from '@nestjs/common';
import { RequireGlobalAccess } from '../authorization/authorization.decorators.js';
import type { AuthorizationRequest, GlobalAuthorizationContext } from '../authorization/authorization-context.js';
import { TemaInvalidoError } from './tema.js';
import { WhiteLabelService } from './white-label.service.js';

const semCache = 'private, no-store';

function contexto(req: AuthorizationRequest): GlobalAuthorizationContext {
  const acesso = req.authorizationContext;
  return acesso as GlobalAuthorizationContext;
}

function tipoMidia(tipo: string) {
  if (tipo !== 'logo' && tipo !== 'favicon') throw new TemaInvalidoError('Selecione logo ou favicon.');
  return tipo;
}

function revisaoDaQuery(revisao: unknown) {
  if (typeof revisao !== 'string' || !/^\d{1,10}$/.test(revisao)) {
    throw new TemaInvalidoError('Informe a revisão atual do rascunho.');
  }
  return Number(revisao);
}

@Controller('super-admin/empresas/:id/white-label')
@RequireGlobalAccess()
export class WhiteLabelController {
  constructor(private readonly marcas: WhiteLabelService) {}

  @Get()
  @Header('Cache-Control', semCache)
  consultar(@Req() req: AuthorizationRequest, @Param('id') id: string) {
    return this.marcas.consultar(contexto(req), id);
  }

  @Patch('rascunho')
  @Header('Cache-Control', semCache)
  editar(@Req() req: AuthorizationRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.marcas.editar(contexto(req), id, body);
  }

  @Get('preview')
  @Header('Cache-Control', semCache)
  preview(@Req() req: AuthorizationRequest, @Param('id') id: string) {
    return this.marcas.preview(contexto(req), id);
  }

  @Post('publicar')
  @HttpCode(200)
  @Header('Cache-Control', semCache)
  publicar(@Req() req: AuthorizationRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.marcas.publicar(contexto(req), id, body);
  }

  @Put('rascunho/:tipo')
  @Header('Cache-Control', semCache)
  enviar(
    @Req() req: AuthorizationRequest, @Param('id') id: string, @Param('tipo') tipo: string,
    @Query('revisao') revisao: unknown, @Body() body: unknown,
  ) {
    if (!Buffer.isBuffer(body)) throw new TemaInvalidoError('Envie uma imagem binária PNG ou WebP.');
    return this.marcas.enviarMidia(
      contexto(req), id, tipoMidia(tipo), revisaoDaQuery(revisao), body,
      req.headers['content-type'] ?? '',
    );
  }

  @Get('preview/:tipo')
  @Header('Cache-Control', semCache)
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cross-Origin-Resource-Policy', 'same-origin')
  async abrir(
    @Req() req: AuthorizationRequest, @Param('id') id: string, @Param('tipo') tipo: string,
    @Query('revisao') revisao: unknown,
  ) {
    const { midia, stream } = await this.marcas.abrirPrevia(
      contexto(req), id, tipoMidia(tipo), revisaoDaQuery(revisao),
    );
    return new StreamableFile(stream, { type: midia.mime, length: midia.tamanho });
  }
}
