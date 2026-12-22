import { Injectable } from '@nestjs/common';
import { criarAdministradorNaTransacao } from '../../administradores/prisma-administradores.repository.js';
import type { CadastroAdministrador } from '../../administradores/administradores.repository.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { GlobalAuthorizationContext } from '../../authorization/authorization-context.js';
import { PrismaAuditRepositoryFactory } from '../../audit/infrastructure/prisma-audit.repository.js';
import {
  ApplicationError,
  type ErrorCategory,
} from '../../common/errors/application-error.js';
import { GlobalTransactionExecutor } from '../../database/transaction-executors.js';
import { prismaTransactionOperation } from '../../database/prisma-transaction-executors.js';
import {
  EmpresasAdministrativasRepository,
  type EmpresasAdministrativasTransaction,
  type CadastroEmpresa,
  type CadastroPrimeiraFilial,
  type EmpresaAdministrativa,
  type BuscaEmpresas,
  type PaginaEmpresas,
} from '../domain/empresas-administrativas.repository.js';

import type {
  AlteracaoModular,
  ConfiguracaoModularPersistida,
} from '../domain/modulos-empresa.js';

type EmpresaJson = Omit<EmpresaAdministrativa, 'createdAt' | 'updatedAt'> & {
  createdAt: string;
  updatedAt: string;
};
function empresaFromJson(value: EmpresaJson): EmpresaAdministrativa {
  return {
    id: value.id,
    razaoSocial: value.razaoSocial,
    nomeFantasia: value.nomeFantasia,
    cnpj: value.cnpj,
    segmento: value.segmento,
    status: value.status,
    createdAt: new Date(value.createdAt),
    updatedAt: new Date(value.updatedAt),
  };
}

class PrismaEmpresasAdministrativasTransaction {
  criarAdministrador(empresaId: string, cadastro: CadastroAdministrador) {
    return criarAdministradorNaTransacao(this.tx, empresaId, cadastro);
  }
  readonly auditoria;
  constructor(
    private readonly tx: Prisma.TransactionClient,
    audit: PrismaAuditRepositoryFactory,
  ) {
    this.auditoria = audit.forTransaction(tx);
  }

  async criar(dados: CadastroEmpresa, filial: CadastroPrimeiraFilial) {
    const [row] = await this.tx.$queryRaw<
      Array<{ dados: EmpresaJson }>
    >`SELECT public.korus_admin_criar_empresa(${dados.razaoSocial}, ${dados.nomeFantasia}, ${dados.cnpj}, ${filial.nome}, ${filial.cnpj}, ${filial.endereco}, ${filial.contato}, ${dados.segmento ?? null}) AS dados`;
    return empresaFromJson(row.dados);
  }
  async consultarModulos(id: string) {
    const [row] = await this.tx.$queryRaw<Array<{ dados: ConfiguracaoModularPersistida }>>`
      SELECT public.korus_admin_consultar_modulos(${id}::UUID) AS dados
    `;
    return row.dados;
  }
  async alterarModulos(id: string, comando: AlteracaoModular) {
    const alteracoes = JSON.stringify(comando.alteracoes);
    const [row] = await this.tx.$queryRaw<Array<{ dados: ConfiguracaoModularPersistida }>>`
      SELECT public.korus_admin_alterar_modulos(
        ${id}::UUID, ${comando.versaoEsperada}::BIGINT, ${alteracoes}::JSONB, ${comando.justificativa}::TEXT
      ) AS dados
    `;
    return row.dados;
  }
  async listar(busca: BuscaEmpresas): Promise<PaginaEmpresas> {
    const [row] = await this.tx.$queryRaw<
      Array<{ dados: { itens: EmpresaJson[]; total: number } }>
    >`SELECT public.korus_admin_listar_empresas(${busca.busca ?? null}, ${busca.cnpj ?? null}, ${busca.status ?? null}, ${busca.pagina}, ${busca.limite}) AS dados`;
    return {
      itens: row.dados.itens.map(empresaFromJson),
      total: row.dados.total,
      pagina: busca.pagina,
      limite: busca.limite,
    };
  }
  async consultar(id: string, bloquear = false) {
    const [row] = await this.tx.$queryRaw<
      Array<{ dados: EmpresaJson }>
    >`SELECT public.korus_admin_consultar_empresa(${id}::UUID, ${bloquear}) AS dados`;
    return empresaFromJson(row.dados);
  }
  async editar(id: string, dados: CadastroEmpresa) {
    const [row] = await this.tx.$queryRaw<
      Array<{ dados: EmpresaJson }>
    >`SELECT public.korus_admin_editar_empresa(${id}::UUID, ${dados.razaoSocial}, ${dados.nomeFantasia}, ${dados.cnpj}, ${dados.segmento ?? null}) AS dados`;
    return empresaFromJson(row.dados);
  }
  async alterarStatus(id: string, status: EmpresaAdministrativa['status']) {
    const [row] = await this.tx.$queryRaw<
      Array<{ dados: EmpresaJson }>
    >`SELECT public.korus_admin_alterar_status_empresa(${id}::UUID, ${status}) AS dados`;
    return empresaFromJson(row.dados);
  }
  async alterarEstadoConta(id: string, estado: 'ATIVA' | 'BLOQUEADA') {
    const [row] = await this.tx.$queryRaw<
      Array<{
        dados: import('../domain/empresas-administrativas.repository.js').AlteracaoEstadoConta;
      }>
    >`SELECT public.korus_admin_alterar_estado_conta(${id}::UUID, ${estado}) AS dados`;
    return row.dados;
  }
}

@Injectable()
export class PrismaEmpresasAdministrativasRepository extends EmpresasAdministrativasRepository {
  constructor(
    private readonly transactions: GlobalTransactionExecutor,
    private readonly audit: PrismaAuditRepositoryFactory,
  ) {
    super();
  }

  async transaction<T>(
    context: GlobalAuthorizationContext,
    operation: (transaction: EmpresasAdministrativasTransaction) => Promise<T>,
    contaIdParaBloqueio?: string,
  ): Promise<T> {
    try {
      return await this.transactions.execute(
        prismaTransactionOperation(async (tx) => {
          if (contaIdParaBloqueio !== undefined) {
            await tx.$queryRaw`SELECT public.korus_admin_contexto(${context.usuarioId}::UUID, ${contaIdParaBloqueio}::UUID)::TEXT`;
          } else {
            await tx.$queryRaw`SELECT public.korus_admin_contexto(${context.usuarioId}::UUID)::TEXT`;
          }
          return operation(
            new PrismaEmpresasAdministrativasTransaction(tx, this.audit),
          );
        }),
      );
    } catch (error) {
      // Only SQLSTATEs deliberately emitted by the fixed administrative functions are public business errors.
      const adapter =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2010'
          ? (error.meta?.driverAdapterError as
              { cause?: { originalCode?: string; kind?: string } } | undefined)
          : undefined;
      const code =
        adapter?.cause?.kind === 'postgres'
          ? adapter.cause.originalCode
          : undefined;
      const categories: Record<string, ErrorCategory> = {
        K0400: 'VALIDATION',
        K0403: 'AUTHORIZATION',
        K0404: 'NOT_FOUND',
        K0409: 'CONFLICT',
      };
      if (code && categories[code])
        throw new ApplicationError(
          categories[code],
          'Operação administrativa rejeitada.',
        );
      throw error;
    }
  }
}
