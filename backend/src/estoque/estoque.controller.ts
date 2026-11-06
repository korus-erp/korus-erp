import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { RequireFilialAccess } from '../authorization/authorization.decorators.js';
import type {
  AuthorizationRequest,
  TenantAuthorizationContext,
} from '../authorization/authorization-context.js';
import { EstoqueService } from './estoque.service.js';
import { ReconciliacaoService } from './reconciliacao.service.js';

@Controller('empresas/:empresaId/filiais/:filialId/estoque')
@RequireFilialAccess()
export class EstoqueController {
  constructor(
    private readonly estoque: EstoqueService,
    private readonly reconciliacao: ReconciliacaoService,
  ) {}

  @Get('reconciliacao/:produtoId')
  diagnosticar(
    @Req() req: AuthorizationRequest,
    @Param('produtoId') produtoId: string,
  ) {
    return this.reconciliacao.diagnosticar(
      req.authorizationContext as TenantAuthorizationContext,
      produtoId,
    );
  }

  @Post('reconciliacao/:produtoId')
  reconciliar(
    @Req() req: AuthorizationRequest,
    @Param('produtoId') produtoId: string,
    @Body() body: unknown,
  ) {
    return this.reconciliacao.confirmar(
      req.authorizationContext as TenantAuthorizationContext,
      produtoId,
      body,
    );
  }

  @Get('saldos')
  listarSaldos(@Req() req: AuthorizationRequest, @Query() query: unknown) {
    return this.estoque.listarSaldos(
      req.authorizationContext as TenantAuthorizationContext,
      query,
    );
  }

  @Get('saldos/:produtoId')
  consultarSaldo(
    @Req() req: AuthorizationRequest,
    @Param('produtoId') produtoId: string,
  ) {
    return this.estoque.consultarSaldo(
      req.authorizationContext as TenantAuthorizationContext,
      produtoId,
    );
  }

  @Get('movimentos')
  listarMovimentos(@Req() req: AuthorizationRequest, @Query() query: unknown) {
    return this.estoque.listarMovimentos(
      req.authorizationContext as TenantAuthorizationContext,
      query,
    );
  }

  @Post('movimentos')
  criarMovimento(@Req() req: AuthorizationRequest, @Body() body: unknown) {
    return this.estoque.criarMovimento(
      req.authorizationContext as TenantAuthorizationContext,
      body,
    );
  }
}
