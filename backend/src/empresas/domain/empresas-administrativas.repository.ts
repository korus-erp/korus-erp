import type { AuditRepository } from '../../audit/audit.repository.js';
import type { GlobalAuthorizationContext } from '../../authorization/authorization-context.js';
import type {
  CadastroAdministrador,
  AdministradorCriado,
} from '../../administradores/administradores.repository.js';

export type EmpresaAdministrativa = {
  id: string;
  razaoSocial: string;
  nomeFantasia: string;
  cnpj: string;
  status: 'ATIVA' | 'BLOQUEADA';
  createdAt: Date;
  updatedAt: Date;
};

export type CadastroEmpresa = Pick<
  EmpresaAdministrativa,
  'razaoSocial' | 'nomeFantasia' | 'cnpj'
>;
export type CadastroPrimeiraFilial = {
  nome: string;
  cnpj: string;
  endereco: string;
  contato: string;
};
export type BuscaEmpresas = {
  busca?: string;
  cnpj?: string;
  status?: EmpresaAdministrativa['status'];
  pagina: number;
  limite: number;
};
export type PaginaEmpresas = {
  itens: EmpresaAdministrativa[];
  total: number;
  pagina: number;
  limite: number;
};

export type EmpresasAdministrativasTransaction = {
  auditoria: AuditRepository;
  criarAdministrador(
    empresaId: string,
    cadastro: CadastroAdministrador,
  ): Promise<AdministradorCriado>;
  criar(
    cadastro: CadastroEmpresa,
    filial: CadastroPrimeiraFilial,
  ): Promise<EmpresaAdministrativa>;
  listar(busca: BuscaEmpresas): Promise<PaginaEmpresas>;
  consultar(id: string, bloquear?: boolean): Promise<EmpresaAdministrativa>;
  editar(id: string, cadastro: CadastroEmpresa): Promise<EmpresaAdministrativa>;
};

export abstract class EmpresasAdministrativasRepository {
  abstract transaction<T>(
    context: GlobalAuthorizationContext,
    operation: (transaction: EmpresasAdministrativasTransaction) => Promise<T>,
  ): Promise<T>;
}
