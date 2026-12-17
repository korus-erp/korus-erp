import { isUuid } from "../../model/identifiers";
import { dinheiroValido } from "../model/os";
import { caminhoCorrecaoPeca, type CaixaAberto, type ComandoOs } from "../model/operacao";
import { json, OsRequestError } from "./os-http";

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const uuid = (v: unknown): v is string => typeof v === "string" && isUuid(v);
const money = (v: unknown) => typeof v === "string" && dinheiroValido(v);

export async function listarCaixasAbertos(filialId: string, request: typeof fetch = fetch, signal?: AbortSignal): Promise<CaixaAberto[]> {
  const value = await json(`/api/empresa/caixas?filialId=${encodeURIComponent(filialId)}&estado=ABERTO`, undefined, request, signal);
  if (!Array.isArray(value) || !value.every(v => record(v) && uuid(v.id) && v.estado === "ABERTO" && typeof v.abertaEm === "string" && !Number.isNaN(Date.parse(v.abertaEm)))) throw new OsRequestError("unexpected");
  return value.map(({ id, estado, abertaEm }) => ({ id, estado, abertaEm }));
}

export async function executarComando(filialId: string, osId: string, comando: ComandoOs, request: typeof fetch = fetch): Promise<void> {
  const recurso = "referenciaId" in comando ? caminhoCorrecaoPeca(comando.tipo, comando.referenciaId) : comando.tipo;
  const value = await json(`/api/empresa/ordens-servico/${encodeURIComponent(osId)}/${recurso}?filialId=${encodeURIComponent(filialId)}`, comando.input, request);
  if (!record(value)) throw new OsRequestError("unexpected");
  let valid: boolean;
  switch (comando.tipo) {
    case "pagamentos": valid = record(value.pagamento) && uuid(value.pagamento.id) && value.pagamento.osId === osId && value.pagamento.caixaId === comando.input.caixaId && value.pagamento.numeroVersao === comando.input.numeroVersao && value.pagamento.meio === comando.input.meio && money(value.pagamento.valor) && money(value.valorTotal) && money(value.totalPago) && money(value.saldoRestante) && typeof value.repetido === "boolean"; break;
    case "pecas": valid = record(value.uso) && uuid(value.uso.id) && value.uso.osId === osId && value.uso.produtoId === comando.input.produtoId && value.uso.localId === comando.input.localId && value.uso.numeroVersao === comando.input.numeroVersao && value.uso.quantidade === comando.input.quantidade && typeof value.repetido === "boolean"; break;
    case "estorno-peca": {
      const estorno = value.estorno;
      valid = record(estorno) && uuid(estorno.id) && estorno.osId === osId && estorno.usoId === comando.referenciaId &&
        estorno.quantidade === comando.input.quantidade && typeof value.repetido === "boolean";
      break;
    }
    case "conferencia-peca": {
      const conferencia = value.conferencia;
      const { input } = comando;
      valid = record(conferencia) && uuid(conferencia.id) && conferencia.osId === osId &&
        conferencia.estornoId === comando.referenciaId && conferencia.condicao === input.condicao &&
        conferencia.quantidade === input.quantidade && conferencia.localId === (input.condicao === "APTA" ? input.localId : null) &&
        typeof value.repetido === "boolean";
      break;
    }
    case "tecnico": valid = record(value.ordemServico) && value.ordemServico.id === osId && value.ordemServico.tecnicoUsuarioId === comando.input.usuarioId && typeof value.repetido === "boolean"; break;
    case "garantia/decisao": valid = typeof value.repetido === "boolean"; break;
    case "financeiro/eventos": valid = record(value.evento) && uuid(value.evento.id) && value.evento.osId === osId && value.evento.tipo === comando.input.tipo && typeof value.repetido === "boolean"; break;
    case "execucao/iniciar": valid = value.ordemServicoId === osId && value.situacao === "EM_EXECUCAO"; break;
    case "diagnostico/iniciar": valid = value.ordemServicoId === osId && value.situacao === "EM_DIAGNOSTICO"; break;
    case "custodia/saida-terceiro": valid = record(value.evento) && uuid(value.evento.id) && value.ordemServicoSituacao === "EM_TERCEIRO"; break;
    case "custodia/retorno-filial": valid = record(value.evento) && uuid(value.evento.id) && value.ordemServicoSituacao === "EM_EXECUCAO"; break;
    case "decisoes/presencial": valid = uuid(value.decisaoId) && value.numeroVersao === comando.input.numeroVersao && value.situacao === comando.input.tipo && typeof value.repetido === "boolean"; break;
    case "execucao/concluir": valid = ["PRONTA_PARA_RETIRADA", "ENCERRADA"].includes(String(value.ordemServicoSituacao)) && record(value.garantia) && typeof value.repetido === "boolean"; break;
    case "retirada": valid = value.ordemServicoSituacao === "ENCERRADA" && ["REPARO_REALIZADO", "ORCAMENTO_RECUSADO"].includes(String(value.motivoEncerramento)) && typeof value.repetido === "boolean"; break;
  }
  if (!valid) throw new OsRequestError("unexpected");
}
