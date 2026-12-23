import { Injectable } from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';
import type { AuditRepository } from '../audit/audit.repository.js';
import type {
  FilialAuthorizationContext,
  TenantAuthorizationContext,
} from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import {
  cadastrarCliente,
  camposCliente,
  editarCliente,
  listarClientes,
  mascararDocumentoCliente,
  normalizarDocumentoCliente,
  validarIdCliente,
  type DadosCliente,
} from './cliente-dados.js';
import { ClientesRepository } from './clientes.repository.js';

@Injectable()
export class ClientesService {
  constructor(private readonly clientes: ClientesRepository) {}

  listar(contexto: TenantAuthorizationContext, input: unknown) {
    const filtros = listarClientes(input);
    return this.clientes.transaction(contexto, (tx) => tx.listar(filtros));
  }

  consultar(contexto: TenantAuthorizationContext, id: string) {
    validarIdCliente(id);
    return this.clientes.transaction(contexto, (tx) => tx.consultar(id));
  }

  criar(contexto: FilialAuthorizationContext, input: unknown) {
    const dados = cadastrarCliente(input);
    return this.clientes.transaction(
      contexto,
      async (tx) => {
        const cliente = await tx.criar(dados);
        const camposAlterados = ['documento'];
        if (dados.nome !== null) camposAlterados.push('nome');
        if (dados.telefone !== null) camposAlterados.push('telefone');
        if (dados.endereco !== null) camposAlterados.push('endereco');
        await this.auditar(
          tx.auditoria,
          contexto,
          cliente.id,
          'CADASTRAR_CLIENTE',
          camposAlterados,
        );
        return cliente;
      },
      true,
    );
  }

  editar(contexto: FilialAuthorizationContext, id: string, input: unknown) {
    validarIdCliente(id);
    const { versaoEsperada, alteracoes } = editarCliente(input);
    return this.clientes.transaction(
      contexto,
      async (tx) => {
        const atual = await tx.consultar(id);
        if (atual.versao !== versaoEsperada)
          throw new ApplicationError(
            'CONFLICT',
            'O cadastro foi alterado. Revise os dados.',
          );
        const camposAlterados = (
          Object.keys(alteracoes) as (keyof DadosCliente)[]
        ).filter(
          (campo) => !isDeepStrictEqual(atual[campo], alteracoes[campo]),
        );
        if (!camposAlterados.length) return atual;
        const cadastro = await tx.editar(id, versaoEsperada, {
          ...atual,
          ...alteracoes,
        });
        await this.auditar(
          tx.auditoria,
          contexto,
          id,
          'EDITAR_CLIENTE',
          camposAlterados,
        );
        return cadastro;
      },
      true,
    );
  }

  buscar(contexto: TenantAuthorizationContext, input: unknown) {
    const documento = normalizarDocumentoCliente(
      camposCliente(input, ['documento']).documento,
    );
    return this.clientes.transaction(contexto, async (tx) => ({
      cliente: await tx.buscar(documento),
    }));
  }

  async selecionar(contexto: FilialAuthorizationContext, input: unknown) {
    const { cliente } = await this.buscar(contexto, input);
    return {
      cliente: cliente && {
        id: cliente.id,
        nome: cliente.nome,
        documento: mascararDocumentoCliente(cliente.cpf ?? cliente.cnpj!),
      },
    };
  }

  private auditar(
    auditoria: AuditRepository,
    contexto: FilialAuthorizationContext,
    id: string,
    acao: 'CADASTRAR_CLIENTE' | 'EDITAR_CLIENTE',
    camposAlterados: string[],
  ) {
    return auditoria.append({
      ator: { tipo: 'USUARIO', usuarioId: contexto.usuarioId },
      acao,
      entidade: 'CLIENTE',
      entidadeId: id,
      resultado: 'SUCESSO',
      escopo: 'OPERACIONAL',
      empresaId: contexto.empresaId,
      filialId: contexto.filialId,
      antes: null,
      depois: { camposAlterados },
    });
  }
}
