import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { minimizeAuditText } from '../audit/audit-text.js';
import type { AuditValue } from '../audit/audit.repository.js';
import type {
  FilialAuthorizationContext,
  TenantAuthorizationContext,
} from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { SaldoDinheiroInsuficienteError } from '../common/errors/saldo-dinheiro-insuficiente.js';
import { isValidUuid } from '../database/transaction-executors.js';
import {
  formatarCentavos,
  hashComando,
  MEIOS_PAGAMENTO,
  normalizarAbertura,
  normalizarFechamento,
  normalizarMovimento,
  type ContagemCaixa,
  type MeioPagamento,
  type TipoComandoCaixa,
} from './caixa.js';
import {
  CaixaRepository,
  type CaixaFechamentoPersistido,
  type CaixaMovimentoPersistido,
  type CaixaPersistido,
  type CaixaTransaction,
  type ComandoCaixaPersistido,
} from './caixa.repository.js';

type CaixaDetalhePublico = {
  id: string;
  empresaId: string;
  filialId: string;
  estado: 'ABERTO' | 'FECHADO';
  abertaPor: string;
  abertaEm: string;
  fechadoPor: string | null;
  fechadoEm: string | null;
  fundoInicial: string;
  movimentos: ReturnType<typeof movimentoPublico>[];
  fechamento: ReturnType<typeof fechamentoPublico> | null;
};

function escrita(
  context: TenantAuthorizationContext,
): asserts context is FilialAuthorizationContext {
  if (
    context.scope !== 'FILIAL' ||
    context.access !== 'READ_WRITE' ||
    !['ADMINISTRADOR', 'OPERACIONAL'].includes(context.perfil)
  )
    throw new ApplicationError(
      'AUTHORIZATION',
      'A operação exige acesso de escrita à filial autorizada.',
    );
}

function administrador(
  context: TenantAuthorizationContext,
): asserts context is FilialAuthorizationContext {
  escrita(context);
  if (context.perfil !== 'ADMINISTRADOR')
    throw new ApplicationError(
      'AUTHORIZATION',
      'A operação exige perfil de Administrador.',
    );
}

function idValido(id: string, campo: string): void {
  if (typeof id !== 'string' || !isValidUuid(id))
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
}

function centavos(value: string): bigint {
  const parsed = /^(-?)(0|[1-9]\d*)\.(\d{2})$/.exec(value);
  if (!parsed)
    throw new ApplicationError(
      'INTERNAL',
      'Valor monetário persistido inválido.',
    );
  const valueInCents = BigInt(parsed[2]) * 100n + BigInt(parsed[3]);
  return parsed[1] === '-' ? -valueInCents : valueInCents;
}

function movimentoPublico(movimento: CaixaMovimentoPersistido) {
  return {
    id: movimento.id,
    tipo: movimento.tipo,
    meio: movimento.meio,
    valor: movimento.valor,
    motivo: movimento.motivo,
    ordemServicoId: movimento.osId,
    ...(movimento.estorno ? { estorno: movimento.estorno } : {}),
    ...(movimento.vendaId ? { vendaId: movimento.vendaId } : {}),
    atorUsuarioId: movimento.atorUsuarioId,
    ocorridoEm: movimento.ocorridoEm.toISOString(),
  };
}

function fechamentoPublico(fechamento: CaixaFechamentoPersistido) {
  return {
    id: fechamento.id,
    fechadoPor: fechamento.fechadoPor,
    fechadoEm: fechamento.fechadoEm.toISOString(),
    contagens: fechamento.contagens,
  };
}

function caixaPublico(caixa: CaixaPersistido): CaixaDetalhePublico {
  return {
    id: caixa.id,
    empresaId: caixa.empresaId,
    filialId: caixa.filialId,
    estado: caixa.fechadoEm === null ? 'ABERTO' : 'FECHADO',
    abertaPor: caixa.abertaPor,
    abertaEm: caixa.abertaEm.toISOString(),
    fechadoPor: caixa.fechamento?.fechadoPor ?? null,
    fechadoEm: caixa.fechadoEm?.toISOString() ?? null,
    fundoInicial: caixa.fundoInicial,
    movimentos: caixa.movimentos.map(movimentoPublico),
    fechamento:
      caixa.fechamento === null ? null : fechamentoPublico(caixa.fechamento),
  };
}

function resumoCaixa(caixa: CaixaPersistido) {
  return {
    id: caixa.id,
    empresaId: caixa.empresaId,
    filialId: caixa.filialId,
    ...(caixa.vendasLiquidas !== undefined
      ? { vendasLiquidas: caixa.vendasLiquidas }
      : {}),
    estado: caixa.fechadoEm ? 'FECHADO' as const : 'ABERTO' as const,
    abertaPor: caixa.abertaPor,
    abertaEm: caixa.abertaEm.toISOString(),
    fundoInicial: caixa.fundoInicial,
  };
}

function parametroPaginacao(value: unknown, fallback: number, max: number) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || Number(value) > max)
    throw new ApplicationError('VALIDATION', 'Parâmetro de paginação inválido.');
  return Number(value);
}

function comandoValido(
  existente: ComandoCaixaPersistido,
  context: FilialAuthorizationContext,
  tipo: TipoComandoCaixa,
  hashConteudo: string,
  caixaId?: string,
): void {
  if (
    existente.tipo !== tipo ||
    existente.hashConteudo !== hashConteudo ||
    existente.atorUsuarioId !== context.usuarioId ||
    existente.filialId !== context.filialId ||
    (caixaId !== undefined && existente.caixaId !== caixaId)
  )
    throw new ApplicationError(
      'CONFLICT',
      'Chave de idempotência já utilizada com conteúdo incompatível.',
    );
}

function adicionarAuditoria(
  tx: CaixaTransaction,
  context: FilialAuthorizationContext,
  acao: string,
  entidade: 'CAIXA' | 'CAIXA_MOVIMENTO',
  entidadeId: string,
  antes: { [field: string]: AuditValue },
  depois: { [field: string]: AuditValue },
  ocorridoEm?: Date,
): Promise<void> {
  return tx.auditoria.append({
    ocorridoEm,
    ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
    acao,
    entidade,
    entidadeId,
    resultado: 'SUCESSO',
    escopo: 'OPERACIONAL',
    empresaId: context.empresaId,
    filialId: context.filialId,
    antes,
    depois,
  });
}

function contagensComDiferenca(
  esperado: Record<MeioPagamento, string>,
  contado: Record<MeioPagamento, string>,
): ContagemCaixa {
  return Object.fromEntries(
    MEIOS_PAGAMENTO.map((meio) => [
      meio,
      {
        esperado: esperado[meio],
        contado: contado[meio],
        diferenca: formatarCentavos(
          centavos(contado[meio]) - centavos(esperado[meio]),
        ),
      },
    ]),
  ) as ContagemCaixa;
}

function erroPersistenciaCaixa(error: unknown): never {
  const meta =
    error instanceof Error && 'meta' in error
      ? (error.meta as
          | {
              driverAdapterError?: {
                cause?: { originalCode?: string };
              };
            }
          | undefined)
      : undefined;
  const message = error instanceof Error ? error.message : '';
  const databaseCode = /Database error\. Code: `([A-Z0-9]+)`/.exec(
    message,
  )?.[1];
  const code = meta?.driverAdapterError?.cause?.originalCode ?? databaseCode;
  if (code === 'PCA01')
    throw new ApplicationError('CONFLICT', 'Caixa não encontrado ou fechado.');
  if (code === 'PCA02')
    throw new SaldoDinheiroInsuficienteError();
  throw error;
}

@Injectable()
export class CaixaService {
  constructor(private readonly caixas: CaixaRepository) {}

  abrir(context: TenantAuthorizationContext, input: unknown) {
    administrador(context);
    const comando = normalizarAbertura(input);
    const hashConteudo = hashComando(context.filialId, 'ABRIR', comando);
    return this.caixas
      .transaction(context, async (tx) => {
        await tx.bloquearChaveIdempotencia(comando.chaveIdempotencia);
        const existente = await tx.buscarComando(comando.chaveIdempotencia);
        if (existente) {
          comandoValido(existente, context, 'ABRIR', hashConteudo);
          return { ...existente.resultado, repetido: true };
        }

        const caixaId = randomUUID();
        await tx.criarChave({
          chaveIdempotencia: comando.chaveIdempotencia,
          filialId: context.filialId,
          caixaId,
          tipo: 'ABRIR',
          hashConteudo,
        });
        const caixa = await tx.criarCaixa({ ...comando, id: caixaId });
        if (comando.fundoInicial !== '0.00') {
          if (comando.motivoFundoInicial === null)
            throw new ApplicationError(
              'INTERNAL',
              'Fundo inicial positivo sem motivo normalizado.',
            );
          const movimento = await tx.criarMovimento({
            id: randomUUID(),
            caixaId,
            chaveIdempotencia: comando.chaveIdempotencia,
            valor: comando.fundoInicial,
            motivo: comando.motivoFundoInicial,
            tipo: 'FUNDO',
          });
          await adicionarAuditoria(
            tx,
            context,
            'REGISTRAR_FUNDO_CAIXA',
            'CAIXA_MOVIMENTO',
            movimento.id,
            {},
            { tipo: 'FUNDO', valor: movimento.valor, motivo: movimento.motivo },
          );
        }
        await adicionarAuditoria(
          tx,
          context,
          'ABRIR_CAIXA',
          'CAIXA',
          caixa.id,
          {},
          { estado: 'ABERTO', fundoInicial: comando.fundoInicial },
        );
        const resultado = {
          caixa: caixaPublico(await tx.consultar(caixa.id)),
          repetido: false,
        };
        await tx.gravarResultado(comando.chaveIdempotencia, resultado);
        return resultado;
      })
      .catch(erroPersistenciaCaixa);
  }

  listar(context: TenantAuthorizationContext, input: unknown) {
    escrita(context);
    if (
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      Object.keys(input).some((field) => !['estado', 'pagina', 'limite'].includes(field))
    )
      throw new ApplicationError('VALIDATION', 'Filtro de estado inválido.');
    const query = input as Record<string, unknown>;
    const estado = query.estado;
    if (estado !== undefined && estado !== 'ABERTO' && estado !== 'FECHADO')
      throw new ApplicationError('VALIDATION', 'Filtro de estado inválido.');
    if (query.pagina === undefined && query.limite === undefined && estado !== 'FECHADO')
      return this.caixas.transaction(context, async (tx) => (await tx.listarAbertos()).map(resumoCaixa));

    administrador(context);
    const pagina = parametroPaginacao(query.pagina, 1, 100_000);
    const limite = parametroPaginacao(query.limite, 10, 100);
    return this.caixas.transaction(context, async (tx) => {
      const { itens, total } = await tx.listarPagina({ estado, pagina, limite });
      return { itens: itens.map(resumoCaixa), total, pagina, limite };
    }, { consistentSnapshot: true });
  }

  consultar(context: TenantAuthorizationContext, caixaId: string) {
    administrador(context);
    idValido(caixaId, 'Caixa');
    return this.caixas.transaction(context, async (tx) => {
      const caixa = await tx.consultar(caixaId);
      const detalhe = caixaPublico(caixa);
      const nomes = await tx.nomesResponsaveis(caixaId);
      return {
        ...detalhe,
        abertaPorNome: nomes.get(detalhe.abertaPor) ?? null,
        fechadoPorNome: detalhe.fechadoPor ? nomes.get(detalhe.fechadoPor) ?? null : null,
        ...(caixa.retificacoesOs ? { retificacoesOs: caixa.retificacoesOs } : {}),
        vendasLiquidas: formatarCentavos(caixa.movimentos.reduce((saldo, m) => {
          if (m.tipo === 'PAGAMENTO_VENDA') return saldo + centavos(m.valor);
          if (m.tipo === 'ESTORNO_VENDA') return saldo - centavos(m.valor);
          return saldo;
        }, 0n)),
        movimentos: detalhe.movimentos.map(movimento => ({
          ...movimento,
          motivo: movimento.motivo === null ? null : minimizeAuditText(movimento.motivo),
          atorNome: nomes.get(movimento.atorUsuarioId) ?? null,
        })),
        saldoDinheiro: caixa.fechadoEm === null ? await tx.saldoDinheiro(caixaId) : null,
      };
    }, { consistentSnapshot: true });
  }

  registrarFundo(
    context: TenantAuthorizationContext,
    caixaId: string,
    input: unknown,
  ) {
    return this.registrarMovimento(context, caixaId, input, 'FUNDO');
  }

  registrarSangria(
    context: TenantAuthorizationContext,
    caixaId: string,
    input: unknown,
  ) {
    return this.registrarMovimento(context, caixaId, input, 'SANGRIA');
  }

  fechar(context: TenantAuthorizationContext, caixaId: string, input: unknown) {
    administrador(context);
    idValido(caixaId, 'Caixa');
    const comando = normalizarFechamento(input);
    const hashConteudo = hashComando(context.filialId, 'FECHAR', {
      ...comando,
      caixaId,
    });
    return this.caixas
      .transaction(context, async (tx) => {
        await tx.bloquearChaveIdempotencia(comando.chaveIdempotencia);
        const existente = await tx.buscarComando(comando.chaveIdempotencia);
        if (existente) {
          comandoValido(existente, context, 'FECHAR', hashConteudo, caixaId);
          return { ...existente.resultado, repetido: true };
        }
        const fechamentoId = randomUUID();
        await tx.criarChave({
          chaveIdempotencia: comando.chaveIdempotencia,
          filialId: context.filialId,
          caixaId,
          tipo: 'FECHAR',
          hashConteudo,
        });
        await tx.bloquearCaixaAberto(caixaId);
        const esperado = await tx.calcularTotaisEsperados(caixaId);
        const contagens = contagensComDiferenca(esperado, comando.contagens);
        const fechamento = await tx.criarFechamento({
          ...comando,
          id: fechamentoId,
          caixaId,
          contagensCalculadas: contagens,
        });
        await adicionarAuditoria(
          tx,
          context,
          'FECHAR_CAIXA',
          'CAIXA',
          caixaId,
          { estado: 'ABERTO' },
          {
            estado: 'FECHADO',
            fechamentoId: fechamento.id,
            fechadoEm: fechamento.fechadoEm.toISOString(),
            contagens: Object.fromEntries(
              MEIOS_PAGAMENTO.map((meio) => [
                meio,
                {
                  esperado: contagens[meio].esperado,
                  contado: contagens[meio].contado,
                  diferenca: contagens[meio].diferenca,
                },
              ]),
            ),
          },
          fechamento.fechadoEm,
        );
        const resultado = {
          fechamento: fechamentoPublico(fechamento),
          repetido: false,
        };
        await tx.gravarResultado(comando.chaveIdempotencia, resultado);
        return resultado;
      })
      .catch(erroPersistenciaCaixa);
  }

  private registrarMovimento(
    context: TenantAuthorizationContext,
    caixaId: string,
    input: unknown,
    tipo: 'FUNDO' | 'SANGRIA',
  ) {
    administrador(context);
    idValido(caixaId, 'Caixa');
    const comando = normalizarMovimento(input);
    const hashConteudo = hashComando(context.filialId, tipo, {
      ...comando,
      caixaId,
    });
    return this.caixas
      .transaction(context, async (tx) => {
        await tx.bloquearChaveIdempotencia(comando.chaveIdempotencia);
        const existente = await tx.buscarComando(comando.chaveIdempotencia);
        if (existente) {
          comandoValido(existente, context, tipo, hashConteudo, caixaId);
          return { ...existente.resultado, repetido: true };
        }
        const caixa = await tx.consultar(caixaId);
        if (caixa.fechadoEm !== null)
          throw new ApplicationError(
            'CONFLICT',
            'Caixa não encontrado ou fechado.',
          );
        if (
          tipo === 'SANGRIA' &&
          centavos(comando.valor) > centavos(await tx.saldoDinheiro(caixaId))
        )
          throw new SaldoDinheiroInsuficienteError();
        await tx.criarChave({
          chaveIdempotencia: comando.chaveIdempotencia,
          filialId: context.filialId,
          caixaId,
          tipo,
          hashConteudo,
        });
        const movimento = await tx.criarMovimento({
          ...comando,
          id: randomUUID(),
          caixaId,
          tipo,
        });
        await adicionarAuditoria(
          tx,
          context,
          tipo === 'FUNDO'
            ? 'REGISTRAR_FUNDO_CAIXA'
            : 'REGISTRAR_SANGRIA_CAIXA',
          'CAIXA_MOVIMENTO',
          movimento.id,
          {},
          { tipo, valor: movimento.valor, motivo: movimento.motivo },
        );
        const resultado = {
          movimento: movimentoPublico(movimento),
          saldoDinheiro: await tx.saldoDinheiro(caixaId),
          repetido: false,
        };
        await tx.gravarResultado(comando.chaveIdempotencia, resultado);
        return resultado;
      })
      .catch(erroPersistenciaCaixa);
  }
}
