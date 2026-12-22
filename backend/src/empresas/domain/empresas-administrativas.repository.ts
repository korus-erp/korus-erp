import type { AuditRepository } from '../../audit/audit.repository.js';
import type { GlobalAuthorizationContext } from '../../authorization/authorization-context.js';
import type {
  CadastroAdministrador,
  AdministradorCriado,
} from '../../administradores/administradores.repository.js';

import type {
  AlteracaoModular,
  ConfiguracaoModularPersistida,
} from './modulos-empresa.js';

export type EmpresaAdministrativa = {
  id: string;
  razaoSocial: string;
  nomeFantasia: string;
  cnpj: string;
  segmento: string | null;
  status: 'ATIVA' | 'BLOQUEADA';
  createdAt: Date;
  updatedAt: Date;
};
export type EstadoContaAdministrativa =
  'PENDENTE_ATIVACAO' | 'ATIVA' | 'BLOQUEADA' | 'DESATIVADA';
export type AlteracaoEstadoConta = {
  id: string;
  empresaId: string | null;
  antes: { estado: EstadoContaAdministrativa; habilitada: boolean };
  depois: { estado: EstadoContaAdministrativa; habilitada: boolean };
};

export type CadastroEmpresa = Pick<
  EmpresaAdministrativa,
  'razaoSocial' | 'nomeFantasia' | 'cnpj'
> & { segmento?: string | null };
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
  consultarModulos(id: string): Promise<ConfiguracaoModularPersistida>;
  alterarModulos(id: string, comando: AlteracaoModular): Promise<ConfiguracaoModularPersistida>;
  listar(busca: BuscaEmpresas): Promise<PaginaEmpresas>;
  consultar(id: string, bloquear?: boolean): Promise<EmpresaAdministrativa>;
  editar(id: string, cadastro: CadastroEmpresa): Promise<EmpresaAdministrativa>;
  alterarStatus(
    id: string,
    status: EmpresaAdministrativa['status'],
  ): Promise<EmpresaAdministrativa>;
  alterarEstadoConta(
    id: string,
    estado: Extract<EstadoContaAdministrativa, 'ATIVA' | 'BLOQUEADA'>,
  ): Promise<AlteracaoEstadoConta>;
};

export abstract class EmpresasAdministrativasRepository {
  abstract transaction<T>(
    context: GlobalAuthorizationContext,
    operation: (transaction: EmpresasAdministrativasTransaction) => Promise<T>,
    contaIdParaBloqueio?: string,
  ): Promise<T>;
}
