import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpException,
  Param,
  Post,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { RequireFilialAccess } from '../../authorization/authorization.decorators.js';
import type { AuthorizationRequest } from '../../authorization/authorization-context.js';
import { SESSION_COOKIE } from '../../auth/session-cookie.js';
import { hashToken } from '../../auth/auth.service.js';
import { isValidUuid } from '../../database/transaction-executors.js';
import { AnexosService } from './anexos.service.js';
import { extensoes } from './arquivo.js';

@Controller('empresas/:empresaId/filiais/:filialId/ordens-servico/:osId/anexos')
@RequireFilialAccess()
export class AnexosController {
  constructor(private readonly anexos: AnexosService) {}
  private escopo(req: AuthorizationRequest, osId: string, id?: string) {
    const context = req.authorizationContext;
    if (
      context.scope !== 'FILIAL' ||
      !isValidUuid(osId) ||
      (id !== undefined && !isValidUuid(id))
    )
      throw new BadRequestException();
    return {
      context,
      osId: osId.toLowerCase(),
      sessaoHash: hashToken(req.cookies[SESSION_COOKIE]!),
    };
  }
  @Get()
  @Header('Cache-Control', 'private, no-store, max-age=0')
  listar(@Req() req: AuthorizationRequest, @Param('osId') osId: string) {
    return this.anexos.listar(this.escopo(req, osId));
  }
  @Post()
  @Header('Cache-Control', 'private, no-store, max-age=0')
  async enviar(
    @Req() req: AuthorizationRequest,
    @Param('osId') osId: string,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const item = await this.anexos.enviar(this.escopo(req, osId), req);
    if (item.estado !== 'ATIVO') reply.code(202);
    return item;
  }
  @Delete(':id')
  async excluir(
    @Req() req: AuthorizationRequest,
    @Param('osId') osId: string,
    @Param('id') id: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    if (
      !body ||
      typeof body !== 'object' ||
      Object.keys(body).length !== 1 ||
      !('justificativa' in body) ||
      typeof body.justificativa !== 'string' ||
      !body.justificativa.trim() ||
      body.justificativa.length > 500
    )
      throw new BadRequestException();
    const result = await this.anexos.excluir(
      this.escopo(req, osId, id),
      id,
      body.justificativa.trim(),
    );
    reply
      .header('Cache-Control', 'private, no-store, max-age=0')
      .code(result.estado === 'EXCLUIDO' ? 200 : 202);
    return result;
  }
  @Get(':id/:modo')
  async abrir(
    @Req() req: AuthorizationRequest,
    @Param('osId') osId: string,
    @Param('id') id: string,
    @Param('modo') modo: string,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    if (req.method === 'HEAD')
      throw new HttpException('Método indisponível', 405);
    const scope = this.escopo(req, osId, id);
    if (!['visualizar', 'download'].includes(modo))
      throw new BadRequestException();
    if (req.headers.range)
      throw new HttpException('Intervalo indisponível', 416);
    const { item, stream } = await this.anexos.abrir(
      scope,
      id,
      modo === 'download',
    );
    const cancel = () => stream.destroy();
    reply.raw.once('close', cancel);
    stream.once('close', () => reply.raw.removeListener('close', cancel));
    reply.headers({
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy':
        "sandbox; default-src 'none'; frame-ancestors 'none'",
    });
    return new StreamableFile(stream, {
      type: item.mime,
      length: item.tamanho,
      disposition: `${modo === 'download' ? 'attachment' : 'inline'}; filename="anexo-${id}.${extensoes[item.mime]}"`,
    });
  }
}
