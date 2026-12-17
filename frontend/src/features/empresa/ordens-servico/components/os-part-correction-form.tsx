import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Local } from "@/features/empresa/locais/model/local";
import { gerarUuid } from "@/lib/uuid";
import { listarLocaisAtivos } from "../services/pecas-http";
import { quantidadeCorrecaoValida } from "../model/operacao";
import { OperationForm, selectClass, type PrepararOperacao } from "./os-operation-form";

type Props = {
  tipo: "estorno-peca" | "conferencia-peca";
  referenciaId: string;
  produtoNome: string;
  numeroVersao: number;
  filialId: string;
  maximo: number;
  unidadesElegiveis: string[] | null;
  identificarUnidade: (id: string) => string;
  identificando: boolean;
  disabled: boolean;
  revision: number;
  preparar: PrepararOperacao;
  fechar: () => void;
};

export function OsPartCorrectionForm({ tipo, referenciaId, produtoNome, numeroVersao, filialId, maximo, unidadesElegiveis, identificarUnidade, identificando, disabled, revision, preparar, fechar }: Props) {
  const estorno = tipo === "estorno-peca";
  const [quantidade, setQuantidade] = useState("1");
  const [selecionadas, setSelecionadas] = useState<string[]>([]);
  const [observacao, setObservacao] = useState("");
  const [condicao, setCondicao] = useState<"APTA" | "INAPTA">("APTA");
  const [localId, setLocalId] = useState("");
  const [tentativa, setTentativa] = useState(0);
  const [consulta, setConsulta] = useState<{ chave: string; locais: Local[] | null }>();
  const apta = !estorno && condicao === "APTA";
  const chave = `${filialId}:${revision}:${tentativa}`;
  const resultado = consulta?.chave === chave ? consulta : undefined;

  useEffect(() => {
    if (!apta) return;
    const controller = new AbortController();
    listarLocaisAtivos(filialId, controller.signal).then(
      locais => { if (!controller.signal.aborted) setConsulta({ chave, locais }); },
      () => { if (!controller.signal.aborted) setConsulta({ chave, locais: null }); },
    );
    return () => controller.abort();
  }, [apta, filialId, chave]);

  const selecao = selecionadas.filter(id => unidadesElegiveis?.includes(id));
  const total = unidadesElegiveis ? selecao.length : Number(quantidade);
  const local = apta ? resultado?.locais?.find(item => item.id === localId) : undefined;
  const texto = observacao.trim();
  const invalido = identificando || !quantidadeCorrecaoValida(total, maximo) ||
    (apta ? !local : !texto);

  function revisar() {
    if (invalido) return;
    const comuns = { chaveIdempotencia: gerarUuid(), quantidade: total, ...(unidadesElegiveis ? { unidadesIds: selecao } : {}) };
    const resumo = `${produtoNome} · Versão autorizada do uso: ${numeroVersao} · Quantidade: ${total}`;
    if (estorno) {
      preparar({ tipo, referenciaId, input: { ...comuns, motivo: texto } }, "Estornar peça", "O estorno registra a correção e deixa a peça pendente de conferência física.", resumo, fechar);
      return;
    }
    if (local) {
      preparar({ tipo, referenciaId, input: { ...comuns, condicao: "APTA", localId: local.id, ...(texto ? { observacao: texto } : {}) } }, "Conferir peças estornadas", "As peças aptas voltarão ao estoque do local selecionado.", `${resumo} · ${local.descricao}`, fechar);
      return;
    }
    preparar({ tipo, referenciaId, input: { ...comuns, condicao: "INAPTA", observacao: texto } }, "Conferir peças estornadas", "A destinação das peças inaptas será registrada sem reposição de estoque.", resumo, fechar);
  }

  return <div className="space-y-3 rounded-control border border-line p-3">
    <OperationForm disabled={disabled} submitDisabled={invalido} action={estorno ? "Revisar estorno" : "Revisar conferência"} onReview={revisar}>
      {maximo === 0 ? <p role="status">Nenhuma peça elegível para esta operação.</p> : unidadesElegiveis ? <fieldset className="space-y-1">
        <legend>{estorno ? "Unidades a estornar" : "Unidades a conferir"}</legend>
        {identificando && <p role="status">Buscando IMEIs das unidades…</p>}
        {selecao.length < selecionadas.length && <p role="status">Algumas unidades selecionadas já foram processadas. Confira a seleção atual.</p>}
        {unidadesElegiveis.map(id => <label key={id} className="flex min-h-11 cursor-pointer items-center gap-2 break-all has-disabled:cursor-not-allowed">
          <input type="checkbox" className="cursor-pointer disabled:cursor-not-allowed" disabled={identificando} checked={selecao.includes(id)} onChange={e => setSelecionadas(e.target.checked ? [...selecao, id] : selecao.filter(valor => valor !== id))} />
          {identificarUnidade(id)}
        </label>)}
      </fieldset> : <label className="block text-sm font-medium">{estorno ? "Quantidade a estornar" : "Quantidade a conferir"}
        <Input type="number" required min={1} max={maximo} step={1} value={quantidade} onChange={e => setQuantidade(e.target.value)} />
      </label>}
      {!estorno && <>
        <label className="block text-sm font-medium">Condição da peça
          <select value={condicao} className={selectClass} onChange={e => setCondicao(e.target.value === "INAPTA" ? "INAPTA" : "APTA")}>
            <option value="APTA">Apta para reposição</option>
            <option value="INAPTA">Inapta para reposição</option>
          </select>
        </label>
        {apta && <>
          <label className="block text-sm font-medium">Local de reposição
            <select required disabled={!resultado?.locais?.length} className={selectClass} value={local?.id ?? ""} onChange={e => setLocalId(e.target.value)}>
              <option value="">Selecione um local ativo</option>
              {resultado?.locais?.map(item => <option key={item.id} value={item.id}>{item.descricao}</option>)}
            </select>
          </label>
          {!resultado && <p role="status">Consultando locais ativos…</p>}
          {resultado?.locais?.length === 0 && <p role="status">Nenhum local ativo nesta filial.</p>}
          {resultado?.locais === null && <div>
            <p role="alert">Não foi possível consultar os locais ativos.</p>
            <Button variant="secondary" onClick={() => setTentativa(n => n + 1)}>Consultar locais novamente</Button>
          </div>}
        </>}
      </>}
      <label className="block text-sm font-medium">{estorno ? "Motivo do estorno" : apta ? "Observação" : "Justificativa da destinação"}
        <Textarea required={!apta} maxLength={500} value={observacao} onChange={e => setObservacao(e.target.value)} />
      </label>
    </OperationForm>
    <Button variant="secondary" className="min-h-11" disabled={disabled} onClick={fechar}>Cancelar preenchimento</Button>
  </div>;
}
