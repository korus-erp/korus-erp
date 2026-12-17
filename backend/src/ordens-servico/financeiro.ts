import { ApplicationError } from '../common/errors/application-error.js';
import { formatarCentavos, valorMonetario } from '../caixa/caixa.js';
import { uuid } from './decisao.js';

export const EVENTOS_FINANCEIROS = [
  'CONSENTIR_DIAGNOSTICO', 'REVOGAR_DIAGNOSTICO', 'REDUZIR_DIAGNOSTICO', 'AJUSTAR_VALOR_SERVICO',
  'DEFINIR_SERVICO_NA_RECUSA', 'DEVOLVER_PAGAMENTO', 'RETIFICAR_PAGAMENTO',
] as const;

export type TipoEventoFinanceiro = typeof EVENTOS_FINANCEIROS[number] | 'EXCECAO_RETIRADA';
type DadosEvento = {
  confirmada: true;
  motivo?: string;
  clienteIdentificacao?: string;
  textoApresentado?: string;
  caixaId?: string;
  numeroVersao?: number;
  confirmaSaldoPendente?: boolean;
};

export type ComandoFinanceiro = {
  chaveIdempotencia: string;
  tipo: TipoEventoFinanceiro;
  valor: string | null;
  pagamentoId: string | null;
  dados: DadosEvento;
};

export type EventoFinanceiro = ComandoFinanceiro & {
  id: string; osId: string; atorUsuarioId: string; ocorridoEm: Date; movimentoId: string | null;
};

export type EstadoFinanceiro = {
  propostaId: string | null;
  numeroVersao: number | null;
  valorDevido: string;
  recebidoLiquido: string;
  valorServico: string;
  taxaDevida: string;
  limiteServicoRecusa: string;
  pendenteDiscriminacao: boolean;
};

export function centavos(valor: string) {
  const [inteiro, fracao = ''] = valor.split('.');
  return BigInt(inteiro) * 100n + BigInt(fracao.padEnd(2, '0'));
}

export function saldos(devido: bigint, recebido: bigint) {
  return {
    saldoRestante: formatarCentavos(devido > recebido ? devido - recebido : 0n),
    valorADevolver: formatarCentavos(recebido > devido ? recebido - devido : 0n),
  };
}

export function eventoPublico({ chaveIdempotencia: _chave, ...evento }: EventoFinanceiro) {
  return evento;
}

export function normalizarEventoFinanceiro(input: unknown): ComandoFinanceiro {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new ApplicationError('VALIDATION', 'Evento financeiro inválido.');
  const body = input as Record<string, unknown>;
  const tipo = body.tipo as typeof EVENTOS_FINANCEIROS[number];
  if (!EVENTOS_FINANCEIROS.includes(tipo) || body.confirmada !== true)
    throw new ApplicationError('VALIDATION', 'Confirme a operação financeira.');
  const chaveIdempotencia = uuid(body.chaveIdempotencia, 'Chave de idempotência');
  const campos = ['chaveIdempotencia', 'tipo', 'confirmada'];
  const texto = (campo: string, limite: number) => {
    campos.push(campo);
    const valor = body[campo];
    if (typeof valor !== 'string' || !valor.trim() || valor.trim().length > limite)
      throw new ApplicationError('VALIDATION', 'Preencha o texto exigido para este evento financeiro.');
    return valor.trim();
  };
  const dados: DadosEvento = { confirmada: true };
  const consentimento = tipo === 'CONSENTIR_DIAGNOSTICO';
  const revogacao = tipo === 'REVOGAR_DIAGNOSTICO';
  const compensacao = tipo === 'DEVOLVER_PAGAMENTO' || tipo === 'RETIFICAR_PAGAMENTO';
  let valor: string | null = null;
  let pagamentoId: string | null = null;
  if (!revogacao) {
    campos.push('valor');
    valor = valorMonetario(body.valor, 'Valor', !consentimento && !compensacao).valor;
  }
  if (consentimento) {
    dados.clienteIdentificacao = texto('clienteIdentificacao', 200);
    dados.textoApresentado = texto('textoApresentado', 2000);
  } else if (!revogacao) {
    dados.motivo = texto('motivo', 500);
  }
  if (compensacao) {
    campos.push('pagamentoId');
    pagamentoId = uuid(body.pagamentoId, 'Pagamento original');
    if (tipo === 'DEVOLVER_PAGAMENTO') {
      campos.push('caixaId');
      dados.caixaId = uuid(body.caixaId, 'Caixa');
    } else {
      campos.push('confirmaSaldoPendente');
      if (body.confirmaSaldoPendente !== undefined && typeof body.confirmaSaldoPendente !== 'boolean')
        throw new ApplicationError('VALIDATION', 'Confirmação do saldo inválida.');
      dados.confirmaSaldoPendente = body.confirmaSaldoPendente === true;
    }
  }
  if (tipo === 'AJUSTAR_VALOR_SERVICO') {
    campos.push('numeroVersao');
    if (typeof body.numeroVersao !== 'number' || !Number.isSafeInteger(body.numeroVersao) || body.numeroVersao < 1)
      throw new ApplicationError('VALIDATION', 'Versão da proposta inválida.');
    dados.numeroVersao = body.numeroVersao;
  }
  if (Object.keys(body).some(campo => !campos.includes(campo)))
    throw new ApplicationError('VALIDATION', 'Campos do evento financeiro inválidos.');
  return { chaveIdempotencia, tipo, valor, pagamentoId, dados };
}
