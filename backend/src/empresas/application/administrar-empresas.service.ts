import { Injectable } from '@nestjs/common';
import { validarCadastroAdministrador } from '../../administradores/cadastro-administrador.js';
import type {
  CadastroAdministrador,
  AdministradorCriado,
} from '../../administradores/administradores.repository.js';
import type { GlobalAuthorizationContext } from '../../authorization/authorization-context.js';
import { assertGlobalAuthorization } from '../../authorization/assert-global-authorization.js';
import { ApplicationError } from '../../common/errors/application-error.js';
import { isValidUuid } from '../../database/transaction-executors.js';
import { Cnpj } from '../domain/cnpj.js';
import { normalizarCadastroEmpresa, normalizarSegmento } from '../domain/cadastro-empresa.js';
import { configuracaoModularPublica, validarAlteracaoModular } from '../domain/modulos-empresa.js';
import { validarJustificativaAdministrativa } from '../domain/justificativa-administrativa.js';
import {
  EmpresasAdministrativasRepository,
  type CadastroEmpresa,
  type EmpresaAdministrativa,
  type BuscaEmpresas,
  type CadastroPrimeiraFilial,
} from '../domain/empresas-administrativas.repository.js';

function objeto(
  value: unknown,
  campos: readonly string[],
): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !campos.includes(key))
  ) {
    throw new ApplicationError('VALIDATION', 'Campos cadastrais inválidos.');
  }
  return value as Record<string, unknown>;
}

function texto(value: unknown): string {
  if (typeof value !== 'string' || !value.trim())
    throw new ApplicationError('VALIDATION', 'Campo obrigatório inválido.');
  return value.trim();
}

function validarCadastroEmpresa(input: unknown): {
  empresa: CadastroEmpresa;
  primeiraFilial: CadastroPrimeiraFilial;
  administrador: CadastroAdministrador;
} {
  const body = objeto(input, [
    'razaoSocial',
    'nomeFantasia',
    'cnpj',
    'segmento',
    'primeiraFilial',
    'administrador',
  ]);
  const filial = objeto(body.primeiraFilial, [
    'nome',
    'cnpj',
    'endereco',
    'contato',
  ]);
  const dados = normalizarCadastroEmpresa({
    razaoSocial: body.razaoSocial,
    nomeFantasia: body.nomeFantasia,
    cnpj: body.cnpj,
    segmento: body.segmento,
    primeiraFilial: {
      nome: filial.nome,
      cnpj: filial.cnpj,
      endereco: filial.endereco,
      contato: filial.contato,
    },
  });
  return {
    administrador: validarCadastroAdministrador(body.administrador),
    empresa: dados.empresa,
    primeiraFilial: {
      ...dados.primeiraFilial,
      cnpj: dados.primeiraFilial.cnpj.value,
    },
  };
}

function idValido(id: string): void {
  if (typeof id !== 'string' || !isValidUuid(id))
    throw new ApplicationError('VALIDATION', 'Identificador inválido.');
}

function alteracoes(empresa: EmpresaAdministrativa) {
  return {
    razaoSocial: empresa.razaoSocial,
    nomeFantasia: empresa.nomeFantasia,
    cnpj: empresa.cnpj,
    status: empresa.status,
    segmentoInformado: empresa.segmento !== null,
  };
}

@Injectable()
export class AdministrarEmpresasService {
  constructor(private readonly empresas: EmpresasAdministrativasRepository) {}

  async criar(
    context: GlobalAuthorizationContext,
    input: unknown,
  ): Promise<EmpresaAdministrativa & { administrador: AdministradorCriado }> {
    assertGlobalAuthorization(context);
    const dados = validarCadastroEmpresa(input);
    return this.empresas.transaction(context, async (tx) => {
      const empresa = await tx.criar(dados.empresa, dados.primeiraFilial);
      const administrador = await tx.criarAdministrador(
        empresa.id,
        dados.administrador,
      );
      await tx.auditoria.append({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao: 'CRIAR_EMPRESA',
        entidade: 'EMPRESA',
        entidadeId: empresa.id,
        resultado: 'SUCESSO',
        escopo: 'ADMINISTRATIVO',
        empresaId: empresa.id,
        filialId: null,
        antes: null,
        depois: { ...alteracoes(empresa), primeiraFilialCriada: true },
      });
      return { ...empresa, administrador };
    });
  }

  async listar(context: GlobalAuthorizationContext, input: unknown) {
    assertGlobalAuthorization(context);
    const query = objeto(input, [
      'busca',
      'cnpj',
      'status',
      'pagina',
      'limite',
    ]);
    const inteiro = (value: unknown, padrao: number, maximo: number) => {
      if (value === undefined) return padrao;
      if (
        typeof value !== 'string' ||
        !/^[1-9]\d*$/.test(value) ||
        !Number.isSafeInteger(Number(value)) ||
        Number(value) > maximo
      )
        throw new ApplicationError('VALIDATION', 'Paginação inválida.');
      return Number(value);
    };
    const busca: BuscaEmpresas = {
      pagina: inteiro(query.pagina, 1, 100000),
      limite: inteiro(query.limite, 20, 100),
    };
    if (query.busca !== undefined) busca.busca = texto(query.busca);
    if (query.cnpj !== undefined)
      busca.cnpj = Cnpj.from(texto(query.cnpj)).value;
    if (query.status !== undefined) {
      if (query.status !== 'ATIVA' && query.status !== 'BLOQUEADA')
        throw new ApplicationError('VALIDATION', 'Status inválido.');
      busca.status = query.status;
    }
    return this.empresas.transaction(context, (tx) => tx.listar(busca));
  }

  async consultar(context: GlobalAuthorizationContext, id: string) {
    assertGlobalAuthorization(context);
    idValido(id);
    return this.empresas.transaction(context, (tx) => tx.consultar(id));
  }

  async consultarModulos(context: GlobalAuthorizationContext, id: string) {
    assertGlobalAuthorization(context);
    idValido(id);
    return this.empresas.transaction(context, async (tx) =>
      configuracaoModularPublica(await tx.consultarModulos(id)),
    );
  }

  async alterarModulos(
    context: GlobalAuthorizationContext,
    id: string,
    input: unknown,
  ) {
    assertGlobalAuthorization(context);
    idValido(id);
    const comando = validarAlteracaoModular(
      objeto(input, ['versaoEsperada', 'alteracoes', 'justificativa']),
    );
    return this.empresas.transaction(context, async (tx) =>
      configuracaoModularPublica(await tx.alterarModulos(id, comando)),
    );
  }

  async editar(
    context: GlobalAuthorizationContext,
    id: string,
    input: unknown,
  ) {
    assertGlobalAuthorization(context);
    idValido(id);
    const body = objeto(input, ['razaoSocial', 'nomeFantasia', 'cnpj', 'segmento']);
    if (!Object.keys(body).length)
      throw new ApplicationError('VALIDATION', 'Edição vazia.');
    // Validate supplied fields before opening the transaction. Omitted fields retain their value.
    const patch: Partial<CadastroEmpresa> = {};
    if (Object.hasOwn(body, 'razaoSocial'))
      patch.razaoSocial = texto(body.razaoSocial);
    if (Object.hasOwn(body, 'nomeFantasia'))
      patch.nomeFantasia = texto(body.nomeFantasia);
    if (Object.hasOwn(body, 'cnpj'))
      patch.cnpj = Cnpj.from(texto(body.cnpj)).value;
    if (Object.hasOwn(body, 'segmento'))
      patch.segmento = normalizarSegmento(body.segmento);
    return this.empresas.transaction(context, async (tx) => {
      const antes = await tx.consultar(id, true);
      const empresa = await tx.editar(id, {
        razaoSocial: antes.razaoSocial,
        nomeFantasia: antes.nomeFantasia,
        cnpj: antes.cnpj,
        segmento: antes.segmento,
        ...patch,
      });
      await tx.auditoria.append({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao: 'EDITAR_EMPRESA',
        entidade: 'EMPRESA',
        entidadeId: id,
        resultado: 'SUCESSO',
        escopo: 'ADMINISTRATIVO',
        empresaId: id,
        filialId: null,
        antes: alteracoes(antes),
        depois: {
          ...alteracoes(empresa),
          segmentoAlterado: antes.segmento !== empresa.segmento,
        },
      });
      return empresa;
    });
  }

  bloquear(context: GlobalAuthorizationContext, id: string, input: unknown) {
    return this.alterarStatus(context, id, 'BLOQUEADA', input);
  }

  desbloquear(context: GlobalAuthorizationContext, id: string, input: unknown) {
    return this.alterarStatus(context, id, 'ATIVA', input);
  }

  private async alterarStatus(
    context: GlobalAuthorizationContext,
    id: string,
    status: EmpresaAdministrativa['status'],
    input: unknown,
  ) {
    assertGlobalAuthorization(context);
    idValido(id);
    const justificativa = validarJustificativaAdministrativa(input);
    return this.empresas.transaction(context, async (tx) => {
      const antes = await tx.consultar(id, true);
      const empresa = await tx.alterarStatus(id, status);
      await tx.auditoria.append({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao:
          status === 'BLOQUEADA' ? 'BLOQUEAR_EMPRESA' : 'DESBLOQUEAR_EMPRESA',
        entidade: 'EMPRESA',
        entidadeId: id,
        resultado: 'SUCESSO',
        escopo: 'ADMINISTRATIVO',
        empresaId: id,
        filialId: null,
        antes: { status: antes.status },
        depois: { status: empresa.status, justificativa },
      });
      return empresa;
    });
  }
}
