import type { Cnpj } from './cnpj.js';
import type { AuditRepository } from '../../audit/audit.repository.js';

export type PrimeiraFilialParaCriacao = {
  nome: string;
  cnpj: Cnpj;
  endereco: string;
  contato: string;
};

export type EmpresaCriada = {
  empresa: {
    id: string;
    status: 'ATIVA';
  };
  primeiraFilial: {
    id: string;
    empresaId: string;
    ativa: true;
  };
};

export type EmpresaPersistida = EmpresaCriada['empresa'];
export type FilialPersistida = EmpresaCriada['primeiraFilial'];

export abstract class EmpresasTransaction {
  abstract readonly auditoria: AuditRepository;

  abstract criarEmpresa(): Promise<EmpresaPersistida>;

  abstract criarFilial(
    empresaId: string,
    filial: PrimeiraFilialParaCriacao,
  ): Promise<FilialPersistida>;
}

export abstract class EmpresasRepository {
  abstract transaction<T>(
    operation: (transaction: EmpresasTransaction) => Promise<T>,
  ): Promise<T>;
}
