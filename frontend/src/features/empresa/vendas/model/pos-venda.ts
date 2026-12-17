import type { DetalheVenda, OperacaoPos } from "./historico";
import { centavos, decimal } from "./recebimento";

export type ModoPos = "cancelar" | "parcial" | "integral" | "inspecionar";
export type LinhaRetorno = {
  chave: string; itemVendaId: string; nome: string; quantidade: string; maximo: number;
  unidadesDisponiveis: string[] | null; unidadesIds: string[];
  resultado: "PENDENTE_INSPECAO" | "APTO_REVENDA" | "NAO_APTO_REVENDA";
  condicao: string; destinacao: string; localId: string;
};
export function linhasRetorno(venda: DetalheVenda, modo: ModoPos, origem?: OperacaoPos): LinhaRetorno[] {
  return venda.itens.flatMap<LinhaRetorno>(item => {
    const rateio = venda.rateios?.find(r => r.itemId === item.id);
    if (!rateio) return [];
    const retornos = (venda.posVenda ?? []).flatMap(o => o.itens).filter(i => i.itemVendaId === item.id);
    const pendentes = origem?.itens.filter(i => i.itemVendaId === item.id && i.pendente > 0) ?? [];
    const maximo = modo === "inspecionar" ? pendentes.reduce((s, i) => s + i.pendente, 0) : rateio.remanescente;
    if (!maximo) return [];
    const unidadesDisponiveis = item.controleEstoque === "UNIDADES" ? modo === "inspecionar"
      ? pendentes.flatMap(i => i.unidadeId ? [i.unidadeId] : [])
      : rateio.unidades.filter(u => !retornos.some(i => i.unidadeId === u.unidadeId)).map(u => u.unidadeId) : null;
    const todas = modo === "cancelar" || modo === "integral";
    const base = { itemVendaId: item.id, resultado: "PENDENTE_INSPECAO" as const, condicao: "", destinacao: "", localId: "" };
    return unidadesDisponiveis ? unidadesDisponiveis.map((id, i) => ({ ...base, chave: item.id + ":" + id, nome: item.nomeProduto + " · unidade " + (i + 1), quantidade: todas ? "1" : "0", maximo: 1, unidadesDisponiveis: [id], unidadesIds: todas ? [id] : [] }))
      : [{ ...base, chave: item.id + ":0", nome: item.nomeProduto, quantidade: todas ? String(maximo) : "0", maximo, unidadesDisponiveis: null, unidadesIds: [] }];
  });
}
export function quantidadeRetorno(linha: LinhaRetorno) { return linha.unidadesDisponiveis ? linha.unidadesIds.length : Number(linha.quantidade); }
export function valorRetorno(venda: DetalheVenda, linhas: LinhaRetorno[]) {
  const acumuladas = new Map<string, number>();
  return linhas.reduce((soma, linha) => {
    const q = quantidadeRetorno(linha);
    if (!Number.isSafeInteger(q) || q <= 0 || q > linha.maximo) return soma;
    const rateio = venda.rateios!.find(r => r.itemId === linha.itemVendaId)!;
    if (linha.unidadesDisponiveis) return soma + rateio.unidades.filter(u => linha.unidadesIds.includes(u.unidadeId)).reduce((s, u) => s + centavos(u.liquido), BigInt(0));
    const item = venda.itens.find(i => i.id === linha.itemVendaId)!;
    const n = BigInt(item.quantidade), valor = centavos(rateio.liquido);
    const cota = (q: number) => (BigInt(2) * valor * BigInt(q) + n) / (BigInt(2) * n);
    const anterior = rateio.devolvida + (acumuladas.get(linha.itemVendaId) ?? 0);
    acumuladas.set(linha.itemVendaId, anterior + q - rateio.devolvida);
    return soma + cota(anterior + q) - cota(anterior);
  }, BigInt(0));
}

export function dividirLinha(linhas: LinhaRetorno[], index: number, quantidade: number) {
  const linha = linhas[index];
  const atual = quantidadeRetorno(linha);
  if (linha.unidadesDisponiveis || !Number.isSafeInteger(quantidade) || quantidade < 1 || quantidade >= atual) return linhas;
  return [...linhas.slice(0, index), { ...linha, quantidade: String(atual - quantidade) }, { ...linha, chave: linha.itemVendaId + ":" + linhas.length, nome: linha.nome + " · grupo " + (linhas.length + 1), quantidade: String(quantidade) }, ...linhas.slice(index + 1)];
}

export type ParcelasEstorno = Record<string, { valor: string; confirmado: boolean }>;
export type ComandoPos = { path: string; body: Record<string, unknown> };
type FormularioPos = { modo: ModoPos; linhas: LinhaRetorno[]; parcelas: ParcelasEstorno; caixaId: string; justificativa: string; origem?: OperacaoPos };
const valorValido = (v: string) => /^(0|[1-9]\d{0,8})([.,]\d{1,2})?$/.test(v);
const textoValido = (v: string) => !!v.trim() && v.trim().length <= 500 && !/[\u0000-\u001f]/.test(v);
export function avaliarPosVenda(venda: DetalheVenda, form: FormularioPos, locais: { id: string; ativo: boolean }[]) {
  const { linhas, parcelas, modo } = form;
  const posterior = modo === "inspecionar";
  const total = posterior ? BigInt(0) : valorRetorno(venda, linhas);
  const soma = Object.values(parcelas).reduce((s, p) => s + (valorValido(p.valor) ? centavos(p.valor) : BigInt(0)), BigInt(0));
  const acumuladas = new Map<string, number>();
  const unidades = new Set<string>();
  const selecionadas = linhas.filter(l => quantidadeRetorno(l) > 0);
  const validas = linhas.every(l => {
    const q = quantidadeRetorno(l);
    if (!Number.isSafeInteger(q) || q < 0 || q > l.maximo) return false;
    acumuladas.set(l.itemVendaId, (acumuladas.get(l.itemVendaId) ?? 0) + q);
    for (const id of l.unidadesIds) { if (unidades.has(id) || !l.unidadesDisponiveis?.includes(id)) return false; unidades.add(id); }
    return !q || ((posterior ? l.resultado !== "PENDENTE_INSPECAO" : true) && (l.resultado === "PENDENTE_INSPECAO" || (textoValido(l.condicao) && textoValido(l.destinacao) && (l.resultado !== "APTO_REVENDA" || locais.some(local => local.id === l.localId && local.ativo)))));
  });
  const saldosValidos = venda.itens.every(item => {
    const rateio = venda.rateios?.find(r => r.itemId === item.id);
    const maximo = posterior ? form.origem?.itens.filter(i => i.itemVendaId === item.id).reduce((s, i) => s + i.pendente, 0) ?? 0 : rateio?.remanescente ?? 0;
    const q = acumuladas.get(item.id) ?? 0;
    return modo === "cancelar" || modo === "integral" ? q === maximo : q <= maximo;
  });
  const estornosValidos = (venda.pagamentos ?? []).every(p => {
    const parcela = parcelas[p.id];
    if (!parcela?.valor) return true;
    return valorValido(parcela.valor) && centavos(parcela.valor) <= centavos(p.remanescente) && (centavos(parcela.valor) === BigInt(0) || p.meio === "DINHEIRO" || parcela.confirmado);
  });
  return { total, soma, selecionadas, valido: selecionadas.length > 0 && validas && saldosValidos && (posterior || (textoValido(form.justificativa) && !!form.caixaId && estornosValidos && soma === total)) };
}

export function comandoPosVenda(venda: DetalheVenda, form: FormularioPos, chave: string): ComandoPos {
  const { modo, origem, parcelas } = form;
  const posterior = modo === "inspecionar";
  const itens = form.linhas.filter(l => quantidadeRetorno(l) > 0).map(linhaHttp);
  const path = "/" + venda.id + (posterior ? origem?.acao === "CANCELAR_CONCLUIDA" ? "/cancelamento/inspecoes" : `/devolucoes/${origem!.id}/inspecoes` : modo === "cancelar" ? "/cancelamento" : "/devolucoes");
  const estornos = (venda.pagamentos ?? []).flatMap(p => {
    const parcela = parcelas[p.id];
    return parcela?.valor && centavos(parcela.valor) > BigInt(0) ? [{ pagamentoOriginalId: p.id, valor: decimal(centavos(parcela.valor)), ...(p.meio === "DINHEIRO" ? {} : { confirmadoManualmente: true }) }] : [];
  });
  return { path, body: { chaveIdempotencia: chave, versaoEsperada: venda.versao,
    ...(posterior ? { itens } : { caixaId: form.caixaId, justificativa: form.justificativa.trim(), estornos, [modo === "cancelar" ? "destinacoes" : "itens"]: itens }) } };
}
export function linhaHttp(linha: LinhaRetorno) {
  return { itemVendaId: linha.itemVendaId, quantidade: quantidadeRetorno(linha), resultado: linha.resultado,
    ...(linha.unidadesDisponiveis ? { unidadesIds: linha.unidadesIds } : {}),
    ...(linha.resultado !== "PENDENTE_INSPECAO" ? { condicao: linha.condicao.trim(), destinacao: linha.destinacao.trim(), ...(linha.resultado === "APTO_REVENDA" ? { localId: linha.localId } : {}) } : {}) };
}
