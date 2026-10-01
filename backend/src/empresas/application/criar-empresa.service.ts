import { Injectable } from '@nestjs/common';
import type { AuditActor } from '../../audit/audit.repository.js';
import { ApplicationError } from '../../common/errors/application-error.js';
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

const atorTecnicoFundacao = {
  tipo: 'SISTEMA',
  identificadorTecnico: 'korus.foundation',
} as const satisfies AuditActor;

@Injectable()
export class CriarEmpresaService {
  constructor(private readonly empresas: EmpresasRepository) {}

  async execute(
    input: CriarEmpresaInput,
    ator: AuditActor = atorTecnicoFundacao,
  ): Promise<EmpresaCriada> {
    const nome = (input.primeiraFilial.nome ?? '').trim();
    const endereco = (input.primeiraFilial.endereco ?? '').trim();
    const contato = (input.primeiraFilial.contato ?? '').trim();

    if (!nome || !endereco || !contato) {
      throw new ApplicationError(
        'VALIDATION',
        'Campos obrigatórios da filial não podem ser vazios.',
      );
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
      await transaction.auditoria.append({
        ator,
        acao: 'CRIAR_EMPRESA',
        entidade: 'EMPRESA',
        entidadeId: empresa.id,
        resultado: 'SUCESSO',
        escopo: 'ADMINISTRATIVO',
        empresaId: empresa.id,
        // Administrative creation has no selected operational branch.
        filialId: null,
        antes: null,
        depois: { status: empresa.status, primeiraFilialCriada: true },
      });
      return { empresa, primeiraFilial: filial };
    });
  }
}
