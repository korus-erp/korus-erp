import { Injectable } from '@nestjs/common';
import type { GlobalAuthorizationContext } from '../authorization/authorization-context.js';
import { GlobalTransactionExecutor } from '../database/transaction-executors.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  ApplicationError,
  type ErrorCategory,
} from '../common/errors/application-error.js';
import {
  AdministradoresRepository,
  type CadastroAdministrador,
  type AdministradorCriado,
  type EntregaConvite,
  type AdministradorAdministrativo,
  type PaginaAdministradores,
  type ConviteAdministrativo,
} from './administradores.repository.js';

type AdministradorJson = Omit<
  AdministradorAdministrativo,
  'createdAt' | 'updatedAt'
> & { createdAt: string; updatedAt: string };

function administradorFromJson(
  value: AdministradorJson,
): AdministradorAdministrativo {
  return {
    id: value.id,
    nome: value.nome,
    email: value.email,
    empresaId: value.empresaId,
    estado: value.estado,
    habilitada: value.habilitada,
    createdAt: new Date(value.createdAt),
    updatedAt: new Date(value.updatedAt),
  };
}

// Also used by the onboarding participant, on the very same transaction client.
export async function criarAdministradorNaTransacao(
  tx: Prisma.TransactionClient,
  empresaId: string,
  cadastro: CadastroAdministrador,
): Promise<AdministradorCriado> {
  const [row] = await tx.$queryRaw<
    Array<{ dados: AdministradorCriado }>
  >`SELECT public.korus_admin_criar_administrador(${empresaId}::UUID, ${cadastro.nome}, ${cadastro.email}) AS dados`;
  return row.dados;
}

@Injectable()
export class PrismaAdministradoresRepository extends AdministradoresRepository {
  constructor(private readonly transactions: GlobalTransactionExecutor) {
    super();
  }

  private async execute<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.transactions.execute(
        prismaTransactionOperation(operation),
      );
    } catch (error) {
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
          'Operação de administrador rejeitada.',
        );
      throw error;
    }
  }

  listar(
    context: GlobalAuthorizationContext,
    empresaId: string,
    pagina: number,
    limite: number,
  ): Promise<PaginaAdministradores> {
    return this.execute(async (tx) => {
      await tx.$queryRaw`SELECT public.korus_admin_contexto(${context.usuarioId}::UUID)::TEXT`;
      const [row] = await tx.$queryRaw<
        Array<{ dados: { itens: AdministradorJson[]; total: number } }>
      >`SELECT public.korus_admin_listar_administradores(${empresaId}::UUID, ${pagina}, ${limite}) AS dados`;
      return {
        itens: row.dados.itens.map(administradorFromJson),
        total: row.dados.total,
        pagina,
        limite,
      };
    });
  }
  consultar(
    context: GlobalAuthorizationContext,
    empresaId: string,
    usuarioId: string,
  ): Promise<AdministradorAdministrativo> {
    return this.execute(async (tx) => {
      await tx.$queryRaw`SELECT public.korus_admin_contexto(${context.usuarioId}::UUID)::TEXT`;
      const [row] = await tx.$queryRaw<Array<{ dados: AdministradorJson }>>`
        SELECT public.korus_admin_consultar_administrador(${empresaId}::UUID, ${usuarioId}::UUID) AS dados`;
      return administradorFromJson(row.dados);
    });
  }

  consultarConvite(
    context: GlobalAuthorizationContext,
    empresaId: string,
    usuarioId: string,
  ): Promise<ConviteAdministrativo> {
    return this.execute(async (tx) => {
      await tx.$queryRaw`SELECT public.korus_admin_contexto(${context.usuarioId}::UUID)::TEXT`;
      const [row] = await tx.$queryRaw<Array<{ dados: ConviteAdministrativo }>>`
        SELECT public.korus_admin_consultar_convite(${empresaId}::UUID, ${usuarioId}::UUID) AS dados`;
      return row.dados;
    });
  }

  criar(
    context: GlobalAuthorizationContext,
    empresaId: string,
    cadastro: CadastroAdministrador,
  ) {
    return this.execute(async (tx) => {
      await tx.$queryRaw`SELECT public.korus_admin_contexto(${context.usuarioId}::UUID)::TEXT`;
      return criarAdministradorNaTransacao(tx, empresaId, cadastro);
    });
  }
  solicitar(context: GlobalAuthorizationContext, usuarioId: string) {
    return this.execute(async (tx) => {
      await tx.$queryRaw`SELECT public.korus_admin_contexto(${context.usuarioId}::UUID)::TEXT`;
      await tx.$queryRaw`SELECT public.korus_admin_solicitar_convite(${usuarioId}::UUID)::TEXT`;
    });
  }
  reservarTentativa(ipHash: string) {
    return this.execute(async (tx) => {
      const [row] = await tx.$queryRaw<
        Array<{ permitido: boolean }>
      >`SELECT public.korus_convite_limitar(${ipHash}) AS permitido`;
      return row.permitido;
    });
  }
  validarConvite(tokenHash: string) {
    return this.execute(async (tx) => {
      const [row] = await tx.$queryRaw<Array<{ valido: boolean }>>`
        SELECT public.korus_convite_validar(${tokenHash}) AS valido`;
      return row.valido;
    });
  }
  ativar(tokenHash: string, senhaHash: string) {
    return this.execute(async (tx) => {
      const [row] = await tx.$queryRaw<
        Array<{ ativado: boolean }>
      >`SELECT public.korus_convite_ativar(${tokenHash}, ${senhaHash}) AS ativado`;
      return row.ativado;
    });
  }
  obterEntrega(tokenHash: string) {
    return this.execute(async (tx) => {
      const [row] = await tx.$queryRaw<
        Array<{ dados: EntregaConvite | null }>
      >`SELECT public.korus_convite_obter_entrega(${tokenHash}) AS dados`;
      return row.dados;
    });
  }
  concluirEntrega(entrega: EntregaConvite, enviado: boolean) {
    return this.execute(async (tx) => {
      const [row] = await tx.$queryRaw<
        Array<{ concluido: boolean }>
      >`SELECT public.korus_convite_concluir_entrega(${entrega.usuarioId}::UUID, ${entrega.tentativaId}::UUID, ${enviado}) AS concluido`;
      return row.concluido;
    });
  }
}
