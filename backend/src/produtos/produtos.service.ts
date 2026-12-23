import { filtroVenda } from '../estoque/disponibilidade-venda.js';
import { Injectable } from '@nestjs/common';
import type {
  FilialAuthorizationContext,
  TenantAuthorizationContext,
} from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { isValidUuid } from '../database/transaction-executors.js';
import {
  ProdutosRepository,
  type AlteracaoProduto,
  type BuscaProdutos,
  type NovoProduto,
  type Produto,
  type ProdutoCondicao,
} from './produtos.repository.js';

const CAMPOS_PRODUTO = [
  'nome',
  'categoriaId',
  'marca',
  'modelo',
  'cor',
  'armazenamento',
  'condicao',
  'bateria',
  'garantia',
  'codigoBarras',
  'precoCusto',
  'precoVenda',
  'controleEstoque',
];

function objeto(
  value: unknown,
  campos: string[],
  parcial = false,
): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !campos.includes(key)) ||
    (parcial && Object.keys(value).length === 0)
  )
    throw new ApplicationError('VALIDATION', 'Campos inválidos.');
  return value as Record<string, unknown>;
}

function texto(value: unknown, campo: string, maximo?: number): string {
  if (typeof value !== 'string' || !value.trim())
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  const normalizado = value.trim();
  if (maximo !== undefined && normalizado.length > maximo)
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  return normalizado;
}

function idValido(id: string, campo = 'Identificador'): void {
  if (typeof id !== 'string' || !isValidUuid(id))
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
}

function escrita(
  context: TenantAuthorizationContext,
): asserts context is FilialAuthorizationContext {
  if (
    context.scope !== 'FILIAL' ||
    context.access !== 'READ_WRITE' ||
    !['ADMINISTRADOR', 'OPERACIONAL'].includes(context.perfil)
  )
    throw new ApplicationError(
      'AUTHORIZATION',
      'A operação exige acesso de escrita à filial autorizada.',
    );
}

function inteiro(value: unknown, padrao: number, maximo: number): number {
  if (value === undefined) return padrao;
  if (
    typeof value !== 'string' ||
    !/^[1-9]\d*$/.test(value) ||
    !Number.isSafeInteger(Number(value)) ||
    Number(value) > maximo
  )
    throw new ApplicationError('VALIDATION', 'Paginação inválida.');
  return Number(value);
}

function condicao(value: unknown): ProdutoCondicao {
  if (value !== 'NOVO' && value !== 'SEMINOVO')
    throw new ApplicationError('VALIDATION', 'Condição inválida.');
  return value;
}

function valorMonetario(value: unknown, campo: string): string {
  const valor = typeof value === 'string' ? value.trim() : '';
  if (!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(valor))
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  return valor;
}

export function parseProduto(input: unknown, parcial: false): NovoProduto;
export function parseProduto(input: unknown, parcial: true): AlteracaoProduto;
export function parseProduto(
  input: unknown,
  parcial: boolean,
): AlteracaoProduto | NovoProduto {
  const body = objeto(input, CAMPOS_PRODUTO, parcial);
  const dados: AlteracaoProduto = {};
  if (parcial && body.controleEstoque !== undefined)
    throw new ApplicationError('VALIDATION', 'Modo de controle imutável.');
  if (
    !parcial &&
    body.controleEstoque !== 'QUANTIDADE' &&
    body.controleEstoque !== 'UNIDADES'
  )
    throw new ApplicationError('VALIDATION', 'Modo de controle obrigatório.');

  if (body.nome !== undefined) dados.nome = texto(body.nome, 'Nome');
  else if (!parcial)
    throw new ApplicationError('VALIDATION', 'Nome obrigatório.');

  if (body.categoriaId !== undefined) {
    if (typeof body.categoriaId !== 'string')
      throw new ApplicationError('VALIDATION', 'Categoria inválida.');
    idValido(body.categoriaId, 'Categoria');
    dados.categoriaId = body.categoriaId;
  } else if (!parcial)
    throw new ApplicationError('VALIDATION', 'Categoria obrigatória.');

  if (body.precoVenda !== undefined)
    dados.precoVenda = valorMonetario(body.precoVenda, 'Preço de venda');
  else if (!parcial)
    throw new ApplicationError('VALIDATION', 'Preço de venda obrigatório.');

  if (body.precoCusto !== undefined)
    dados.precoCusto =
      body.precoCusto === null
        ? null
        : valorMonetario(body.precoCusto, 'Preço de custo');

  for (const campo of [
    'marca',
    'modelo',
    'cor',
    'armazenamento',
    'bateria',
    'garantia',
    'codigoBarras',
  ] as const) {
    if (body[campo] === undefined) continue;
    const maximo =
      campo === 'bateria' || campo === 'garantia' ? 100 : undefined;
    dados[campo] =
      body[campo] === null ? null : texto(body[campo], campo, maximo);
  }

  if (body.condicao !== undefined)
    dados.condicao = body.condicao === null ? null : condicao(body.condicao);

  if (!parcial) {
    if (
      dados.nome === undefined ||
      dados.categoriaId === undefined ||
      dados.precoVenda === undefined
    )
      throw new ApplicationError('VALIDATION', 'Campos obrigatórios ausentes.');
    return {
      ...dados,
      nome: dados.nome,
      categoriaId: dados.categoriaId,
      precoVenda: dados.precoVenda,
      controleEstoque: body.controleEstoque as NovoProduto['controleEstoque'],
    };
  }
  return dados;
}

export function valorAuditavel(produto: Produto) {
  return {
    nome: produto.nome,
    controleEstoque: produto.controleEstoque,
    categoriaId: produto.categoriaId,
    marca: produto.marca,
    modelo: produto.modelo,
    cor: produto.cor,
    armazenamento: produto.armazenamento,
    condicao: produto.condicao,
    bateria: produto.bateria,
    garantia: produto.garantia,
    codigoBarras: produto.codigoBarras,
    precoCusto: produto.precoCusto,
    precoVenda: produto.precoVenda,
    excluidoEm: produto.excluidoEm?.toISOString() ?? null,
  };
}

@Injectable()
export class ProdutosService {
  constructor(private readonly produtos: ProdutosRepository) {}

  listar(context: TenantAuthorizationContext, input: unknown) {
    const query = objeto(input, [
      'paraVenda',
      'codigoBarras',
      'busca',
      'categoriaId',
      'condicao',
      'pagina',
      'limite',
    ]);
    const paraVenda = filtroVenda(query.paraVenda);
    if (paraVenda && [query.codigoBarras, query.busca].some(
      (termo) => typeof termo === 'string' && /^\d{15}$/.test(termo.trim()),
    )) {
      throw new ApplicationError('VALIDATION', 'Use a busca por corpo JSON para esse termo.');
    }
    return this.listarComFiltros(context, query, paraVenda);
  }

  buscarParaVenda(context: TenantAuthorizationContext, input: unknown) {
    const body = objeto(input, ['codigoBarras', 'busca', 'pagina', 'limite']);
    return this.listarComFiltros(context, body, true);
  }

  private listarComFiltros(
    context: TenantAuthorizationContext,
    query: Record<string, unknown>,
    paraVenda: boolean,
  ) {
    if (
      (paraVenda &&
        (query.categoriaId !== undefined || query.condicao !== undefined)) ||
      (!paraVenda && query.codigoBarras !== undefined)
    )
      throw new ApplicationError(
        'VALIDATION',
        'Combinação de filtros inválida.',
      );
    const busca: BuscaProdutos = {
      paraVenda,
      codigoBarras:
        query.codigoBarras === undefined
          ? undefined
          : texto(query.codigoBarras, 'Código de barras'),
      pagina: inteiro(query.pagina, 1, 100000),
      limite: inteiro(query.limite, 20, 100),
    };
    if (query.busca !== undefined) busca.busca = texto(query.busca, 'Busca');
    if (query.categoriaId !== undefined) {
      if (typeof query.categoriaId !== 'string')
        throw new ApplicationError('VALIDATION', 'Categoria inválida.');
      idValido(query.categoriaId, 'Categoria');
      busca.categoriaId = query.categoriaId;
    }
    if (query.condicao !== undefined) busca.condicao = condicao(query.condicao);
    return this.produtos.transaction(context, (tx) => tx.listar(busca), busca.paraVenda);
  }

  consultar(context: TenantAuthorizationContext, id: string, paraVenda?: unknown) {
    idValido(id);
    const consultaPdv = filtroVenda(paraVenda);
    return this.produtos.transaction(context, (tx) => tx.consultar(id), consultaPdv);
  }

  criar(context: TenantAuthorizationContext, input: unknown) {
    escrita(context);
    const dados = parseProduto(input, false);
    return this.produtos.transaction(context, async (tx) => {
      if (!(await tx.categoriaPertenceEmpresa(dados.categoriaId)))
        throw new ApplicationError('NOT_FOUND', 'Categoria não encontrada.');
      const produto = await tx.criar(dados);
      await tx.auditoria.append({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao: 'CRIAR_PRODUTO',
        entidade: 'PRODUTO',
        entidadeId: produto.id,
        resultado: 'SUCESSO',
        escopo: 'OPERACIONAL',
        empresaId: context.empresaId,
        filialId: context.filialId,
        antes: null,
        depois: valorAuditavel(produto),
      });
      return produto;
    });
  }

  editar(context: TenantAuthorizationContext, id: string, input: unknown) {
    escrita(context);
    idValido(id);
    const dados = parseProduto(input, true);
    return this.produtos.transaction(context, async (tx) => {
      const antes = await tx.consultar(id, true);
      if (
        dados.categoriaId !== undefined &&
        !(await tx.categoriaPertenceEmpresa(dados.categoriaId))
      )
        throw new ApplicationError('NOT_FOUND', 'Categoria não encontrada.');
      const produto = await tx.editar(id, dados);
      await tx.auditoria.append({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao: 'EDITAR_PRODUTO',
        entidade: 'PRODUTO',
        entidadeId: produto.id,
        resultado: 'SUCESSO',
        escopo: 'OPERACIONAL',
        empresaId: context.empresaId,
        filialId: context.filialId,
        antes: valorAuditavel(antes),
        depois: valorAuditavel(produto),
      });
      return produto;
    });
  }

  excluir(context: TenantAuthorizationContext, id: string) {
    escrita(context);
    idValido(id);
    return this.produtos.transaction(context, async (tx) => {
      const antes = await tx.consultar(id, true);
      const produto = await tx.excluir(id, new Date());
      await tx.auditoria.append({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao: 'EXCLUIR_LOGICAMENTE_PRODUTO',
        entidade: 'PRODUTO',
        entidadeId: produto.id,
        resultado: 'SUCESSO',
        escopo: 'OPERACIONAL',
        empresaId: context.empresaId,
        filialId: context.filialId,
        antes: valorAuditavel(antes),
        depois: valorAuditavel(produto),
      });
      return { id: produto.id, excluidoEm: produto.excluidoEm };
    });
  }
}
