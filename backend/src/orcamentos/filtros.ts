import { normalizarDocumentoCliente } from '../clientes/cliente-dados.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { campos, paginacao, uuid } from './rascunho.js';

function invalido(): never {
  throw new ApplicationError('VALIDATION', 'Filtros de orçamento inválidos.');
}
function texto(valor: unknown) {
  if (valor === undefined) return;
  if (
    typeof valor !== 'string' ||
    !valor.trim() ||
    valor.length > 200 ||
    /\p{Cc}/u.test(valor)
  )
    invalido();
  return valor.trim().normalize('NFC');
}
function data(valor: unknown) {
  if (valor === undefined) return;
  if (
    typeof valor !== 'string' ||
    !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(valor) ||
    !Number.isFinite(Date.parse(valor)) ||
    new Date(valor).toISOString().slice(0, 10) !== valor
  )
    invalido();
  return valor;
}
function numeroComercial(valor: unknown) {
  if (valor === undefined) return;
  const digitos = texto(valor)?.match(/^(?:ORC-)?(\d{1,19})$/i)?.[1];
  if (
    !digitos ||
    BigInt(digitos) < 1n ||
    BigInt(digitos) > 9223372036854775807n
  )
    invalido();
  return BigInt(digitos);
}

export function filtrosOrcamento(input: unknown, consolidado: boolean) {
  const {
    numero,
    nome,
    documento,
    vendedor,
    estado,
    criacao,
    validade,
    filialId,
    ...pagina
  } = campos(input, [
    'pagina',
    'limite',
    'numero',
    'nome',
    'documento',
    'vendedor',
    'estado',
    'criacao',
    'validade',
    ...(consolidado ? ['filialId'] : []),
  ]);
  if (
    estado !== undefined &&
    estado !== 'RASCUNHO' &&
    estado !== 'EMITIDO' &&
    estado !== 'EM_CONVERSAO' &&
    estado !== 'CONVERTIDO' &&
    estado !== 'EXPIRADO' &&
    estado !== 'CANCELADO'
  )
    invalido();
  return {
    ...paginacao(pagina),
    numero: numeroComercial(numero),
    nome: texto(nome),
    vendedor: texto(vendedor),
    documento:
      documento === undefined
        ? undefined
        : normalizarDocumentoCliente(documento),
    estado,
    criacao: data(criacao),
    validade: data(validade),
    filialId: filialId === undefined ? undefined : uuid(filialId),
  };
}

export type FiltrosOrcamento = ReturnType<typeof filtrosOrcamento>;
