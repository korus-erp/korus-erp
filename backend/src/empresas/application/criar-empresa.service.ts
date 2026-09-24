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

  async execute(input: CriarEmpresaInput): Promise<EmpresaCriada> {
    const nome = (input.primeiraFilial.nome ?? '').trim();
    const endereco = (input.primeiraFilial.endereco ?? '').trim();
    const contato = (input.primeiraFilial.contato ?? '').trim();

    if (!nome || !endereco || !contato) {
      throw new Error('Campos obrigatórios da filial não podem ser vazios.');
    }

    const primeiraFilial = {
      nome,
      cnpj: Cnpj.from(input.primeiraFilial.cnpj),
      endereco,
      contato,
    };

    return this.empresas.transaction(async (transaction) => {
      const empresa = await transaction.criarEmpresa();
      const filial = await transaction.criarFilial(empresa.id, primeiraFilial);
      return { empresa, primeiraFilial: filial };
    });
  }
}
