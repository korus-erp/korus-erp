import { Controller, Get, Header, Param, Query, Req, StreamableFile, UseGuards } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/session.guard.js';
import { SessionGuard } from '../auth/session.guard.js';
import { contextoDeLeituraDaSessao } from '../authorization/authorization-context.js';
import { RequireProfiles } from '../authorization/authorization.decorators.js';
import { ProfileGuard } from '../authorization/profile.guard.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { PublicacaoService, versaoDaMidia } from './publicacao.service.js';

@Controller('empresa/white-label/publicado')
@RequireProfiles('ADMINISTRADOR', 'OPERACIONAL')
@UseGuards(SessionGuard, ProfileGuard)
export class PublicacaoController {

  constructor(private readonly publicacao: PublicacaoService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async consultar(@Req() req: AuthenticatedRequest) {
    const contexto = contextoDeLeituraDaSessao(req.identidade);
    return { empresa: contexto.empresaId, publicacao: await this.publicacao.consultar(contexto) };
  }

  @Get(':tipo')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cross-Origin-Resource-Policy', 'same-origin')
  async abrir(@Req() req: AuthenticatedRequest, @Param('tipo') tipo: string, @Query('versao') versao: unknown, @Query('empresa') empresa: unknown) {
    if (empresa !== req.identidade.empresaId || (tipo !== 'logo' && tipo !== 'favicon')) throw new ApplicationError('NOT_FOUND', 'Mídia publicada indisponível.');
    const { midia, stream } = await this.publicacao.abrir(contextoDeLeituraDaSessao(req.identidade), tipo, versaoDaMidia(versao));
    return new StreamableFile(stream, { type: midia.mime, length: midia.tamanho });
  }
}
