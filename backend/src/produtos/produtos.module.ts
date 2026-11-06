import { Module } from '@nestjs/common';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { ProdutosController } from './produtos.controller.js';
import { ProdutosRepository } from './produtos.repository.js';
import { ProdutosService } from './produtos.service.js';
import { PrismaProdutosRepository } from './prisma-produtos.repository.js';
import { ImportacaoProdutosService } from './importacao-produtos.service.js';

@Module({
  imports: [AuthorizationModule, AuditModule],
  controllers: [ProdutosController],
  providers: [
    ProdutosService,
    ImportacaoProdutosService,
    { provide: ProdutosRepository, useClass: PrismaProdutosRepository },
  ],
})
export class ProdutosModule {}
