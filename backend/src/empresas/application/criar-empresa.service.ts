import { Injectable } from '@nestjs/common';
import {
  type EmpresaCriada,
  EmpresasRepository,
} from '../domain/empresas.repository.js';
import { Cnpj } from '../domain/cnpj.js';

export type CriarEmpresaInput = {
  primeiraFilial: {
    nome: string;
    cnpj: string;
    endereco: string;
    contato: string;
  };
};

@Injectable()
export class CriarEmpresaService {
  constructor(private readonly empresas: EmpresasRepository) {}

  execute(input: CriarEmpresaInput): Promise<EmpresaCriada> {
    const primeiraFilial = {
      ...input.primeiraFilial,
      cnpj: Cnpj.from(input.primeiraFilial.cnpj),
    };

    return this.empresas.transaction(async (transaction) => {
      const empresa = await transaction.criarEmpresa();
      const filial = await transaction.criarFilial(empresa.id, primeiraFilial);
      return { empresa, primeiraFilial: filial };
    });
  }
}
