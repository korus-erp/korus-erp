import type { AuditEvent, AuditRepository } from '../audit/audit.repository.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';

export type ProdutoCondicao = 'NOVO' | 'SEMINOVO';

export type Produto = {
  controleEstoque: 'QUANTIDADE' | 'UNIDADES';
  id: string;
  empresaId: string;
  filialId: string;
  categoriaId: string;
  nome: string;
  marca: string | null;
  modelo: string | null;
  cor: string | null;
  armazenamento: string | null;
  condicao: ProdutoCondicao | null;
  bateria: string | null;
  garantia: string | null;
  codigoBarras: string | null;
  precoCusto: string | null;
  precoVenda: string;
  excluidoEm: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type AlteracaoProduto = {
  nome?: string;
  categoriaId?: string;
  marca?: string | null;
  modelo?: string | null;
  cor?: string | null;
  armazenamento?: string | null;
  condicao?: ProdutoCondicao | null;
  bateria?: string | null;
  garantia?: string | null;
  codigoBarras?: string | null;
  precoCusto?: string | null;
  precoVenda?: string;
};

export type NovoProduto = AlteracaoProduto & {
  controleEstoque: 'QUANTIDADE' | 'UNIDADES';
  nome: string;
  categoriaId: string;
  precoVenda: string;
};

export type BuscaProdutos = {
  paraVenda?: boolean;
  codigoBarras?: string;
  busca?: string;
  categoriaId?: string;
  condicao?: ProdutoCondicao;
  pagina: number;
  limite: number;
};

export type PaginaProdutos = {
  itens: (
    | Produto
    | Pick<
        Produto,
        'id' | 'nome' | 'codigoBarras' | 'precoVenda' | 'controleEstoque'
      >
  )[];
  total: number;
  pagina: number;
  limite: number;
};

export type ProdutosTransaction = {
  auditoria: AuditRepository;
  categoriaPertenceEmpresa(categoriaId: string): Promise<boolean>;
  criar(dados: NovoProduto): Promise<Produto>;
  listar(busca: BuscaProdutos): Promise<PaginaProdutos>;
  consultar(id: string, bloquear?: boolean): Promise<Produto>;
  editar(id: string, dados: AlteracaoProduto): Promise<Produto>;
  excluir(id: string, excluidoEm: Date): Promise<Produto>;
  bloquearImportacao(): Promise<void>;
  consultarParaImportacao(ids: readonly string[]): Promise<Produto[]>;
  categoriasPorNomes(
    nomes: readonly string[],
  ): Promise<{ consulta: string; id: string; nome: string }[]>;
  criarCategorias(
    nomes: readonly string[],
  ): Promise<{ id: string; nome: string }[]>;
  gravarImportacao(
    linhas: readonly { id?: string; dados: AlteracaoProduto | NovoProduto }[],
  ): Promise<Produto[]>;
  auditarImportacao(events: readonly AuditEvent[]): Promise<void>;
  consultarImportacao(hash: string): Promise<boolean>;
  registrarImportacao(hash: string): Promise<void>;
  exportarProdutos(): Promise<{ produto: Produto; categoria: string }[]>;
};

export abstract class ProdutosRepository {
  abstract transaction<T>(
    context: TenantAuthorizationContext,
    operation: (tx: ProdutosTransaction) => Promise<T>,
    paraVenda?: boolean,
  ): Promise<T>;
}
