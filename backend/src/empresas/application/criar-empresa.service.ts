import { Injectable } from '@nestjs/common';
import type { AuditActor } from '../../audit/audit.repository.js';
import {
  type EmpresaCriada,
  EmpresasRepository,
} from '../domain/empresas.repository.js';
import { normalizarCadastroEmpresa } from '../domain/cadastro-empresa.js';

export type CriarEmpresaInput = {
  razaoSocial: string;
  nomeFantasia: string;
  cnpj: string;
  segmento?: string | null;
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
    const { empresa: cadastro, primeiraFilial } =
      normalizarCadastroEmpresa(input);
    const { razaoSocial, nomeFantasia, cnpj } = cadastro;

    return this.empresas.transaction(async (transaction) => {
      const empresa = await transaction.criarEmpresa(cadastro);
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
        depois: {
          razaoSocial,
          nomeFantasia,
          cnpj,
          status: empresa.status,
          ...(cadastro.segmento ? { segmentoInformado: true } : {}),
          primeiraFilialCriada: true,
        },
      });
      return { empresa, primeiraFilial: filial };
    });
  }
}
