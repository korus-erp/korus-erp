import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import { AuthorizedTenantTransactionExecutor } from '../authorization/authorized-transaction-executor.js';
import { PrismaAuditRepositoryFactory } from '../audit/infrastructure/prisma-audit.repository.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import { ApplicationError } from '../common/errors/application-error.js';
import {
  ClientesRepository,
  type Cliente,
  type ClientesTransaction,
} from './clientes.repository.js';
import type {
  DadosCliente,
  DocumentoCliente,
  FiltrosClientes,
} from './cliente-dados.js';
import { inserirCliente } from './inserir-cliente.js';

const cadastro = {
  id: true,
  cpf: true,
  cnpj: true,
  nome: true,
  telefone: true,
  versao: true,
  enderecoCep: true,
  enderecoLogradouro: true,
  enderecoNumero: true,
  enderecoComplemento: true,
  enderecoBairro: true,
  enderecoCidade: true,
  enderecoUf: true,
} satisfies Prisma.ClienteSelect;

type ClientePersistido = Prisma.ClienteGetPayload<{ select: typeof cadastro }>;

function projetar(row: ClientePersistido): Cliente {
  const { id, cpf, cnpj, nome, telefone, versao } = row;
  const endereco =
    row.enderecoCep &&
    row.enderecoLogradouro &&
    row.enderecoBairro &&
    row.enderecoCidade &&
    row.enderecoUf
      ? {
          cep: row.enderecoCep,
          logradouro: row.enderecoLogradouro,
          numero: row.enderecoNumero,
          complemento: row.enderecoComplemento,
          bairro: row.enderecoBairro,
          cidade: row.enderecoCidade,
          uf: row.enderecoUf,
        }
      : null;
  return { id, cpf, cnpj, nome, telefone, versao, endereco };
}

class PrismaClientesTransaction implements ClientesTransaction {
  readonly auditoria;
  constructor(
    private readonly tx: Prisma.TransactionClient,
    private readonly empresaId: string,
    audit: PrismaAuditRepositoryFactory,
  ) {
    this.auditoria = audit.forTransaction(tx);
  }

  async criar(dados: DadosCliente & { documento: DocumentoCliente }) {
    const { documento, ...cadastroCliente } = dados;
    const inserido = await inserirCliente(this.tx, this.empresaId, {
      ...documento,
      ...cadastroCliente,
    });
    if (!inserido)
      throw new ApplicationError(
        'CONFLICT',
        'Já existe um cliente com esse documento.',
      );
    const row = await this.tx.cliente.findUniqueOrThrow({
      where: { id_empresaId: { id: inserido.id, empresaId: this.empresaId } },
      select: cadastro,
    });
    return projetar(row);
  }

  async buscar(documento: DocumentoCliente) {
    const row = await this.tx.cliente.findFirst({
      where: { empresaId: this.empresaId, ...documento },
      select: cadastro,
    });
    return row ? projetar(row) : null;
  }

  async listar(filtros: FiltrosClientes) {
    const { pagina, limite, busca } = filtros;
    const where: Prisma.ClienteWhereInput = { empresaId: this.empresaId };
    if (busca)
      where.nome = {
        contains: busca.replace(/[\\%_]/g, '\\$&'),
        mode: 'insensitive',
      };
    const total = await this.tx.cliente.count({ where });
    const rows = await this.tx.cliente.findMany({
      where,
      skip: (pagina - 1) * limite,
      take: limite,
      orderBy: [{ nome: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        cpf: true,
        cnpj: true,
        nome: true,
        enderecoBairro: true,
      },
    });
    const itens = rows.map(({ enderecoBairro, ...row }) => ({
      ...row,
      bairro: enderecoBairro,
    }));
    return { itens, total, pagina, limite };
  }

  async consultar(id: string) {
    const row = await this.tx.cliente.findUnique({
      where: { id_empresaId: { id, empresaId: this.empresaId } },
      select: cadastro,
    });
    if (!row)
      throw new ApplicationError('NOT_FOUND', 'Cliente não encontrado.');
    return projetar(row);
  }

  async editar(id: string, versao: number, dados: DadosCliente) {
    const { nome, telefone, endereco } = dados;
    const [resultado] = await this.tx.$queryRaw<{ gravado: boolean }[]>`
      SELECT public.korus_editar_cliente(
        ${id}::uuid, ${versao}::integer, ${nome}, ${telefone}, ${endereco?.cep ?? null},
        ${endereco?.logradouro ?? null}, ${endereco?.numero ?? null}, ${endereco?.complemento ?? null},
        ${endereco?.bairro ?? null}, ${endereco?.cidade ?? null}, ${endereco?.uf ?? null}
      ) AS gravado`;
    if (!resultado?.gravado)
      throw new ApplicationError(
        'CONFLICT',
        'O cadastro foi alterado. Revise os dados.',
      );
    return this.consultar(id);
  }
}

@Injectable()
export class PrismaClientesRepository extends ClientesRepository {
  constructor(
    private readonly executor: AuthorizedTenantTransactionExecutor,
    private readonly audit: PrismaAuditRepositoryFactory,
  ) {
    super();
  }

  transaction<T>(
    contexto: TenantAuthorizationContext,
    operacao: (tx: ClientesTransaction) => Promise<T>,
    escrita = false,
  ) {
    const op = prismaTransactionOperation(async (tx, modulos) => {
      await modulos.exigirCapacidade('CLIENTES');
      return operacao(
        new PrismaClientesTransaction(tx, contexto.empresaId, this.audit),
      );
    });
    return escrita
      ? this.executor.write(contexto, op)
      : this.executor.read(contexto, op, {
          sqlReadOnly: true,
          consistentSnapshot: true,
        });
  }
}
