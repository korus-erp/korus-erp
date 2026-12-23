import { useEffect, useId, useRef, useState } from "react";
import { RecordActions } from "@/components/ui/record-actions";
import { RecordCardContent, ResponsiveRecordContent } from "@/components/ui/record-card";
import type { ItemPecaDocumento } from "../model/documentos";
import { unidadesRestantes } from "../model/operacao";
import { formatarData } from "../model/os";
import { consultarImeisDasPecas } from "../services/pecas-http";
import type { PrepararOperacao } from "./os-operation-form";
import { OsPartCorrectionForm } from "./os-part-correction-form";

type Props = {
  item: ItemPecaDocumento;
  empresaId: string;
  filialId: string;
  podeCorrigir: boolean;
  disabled: boolean;
  revision: number;
  preparar: PrepararOperacao;
};

export function OsPartRecord({ item, empresaId, filialId, podeCorrigir, disabled, revision, preparar }: Props) {
  const { historico } = item;
  const [formulario, setFormulario] = useState<string | null>(null);
  const [consultaImeis, setConsultaImeis] = useState(0);
  const [identificacoes, setIdentificacoes] = useState<{ chave: string; imeis: Map<string, string>; incompletas: number }>();
  const origemFormulario = useRef<{ botao: HTMLButtonElement; referencia: string } | null>(null);
  const botaoEstorno = useRef<HTMLButtonElement>(null);
  const formularioAtivo = useRef<HTMLDivElement>(null);
  const linha = useRef<HTMLLIElement>(null);
  const recuperarFoco = useRef(false);
  const id = useId();
  const idsUnidades = historico?.unidadesIds.join(",") ?? "";
  const produtoId = historico?.produtoId;
  const chave = `${empresaId}:${filialId}:${idsUnidades}:${consultaImeis}`;
  const identificacao = identificacoes?.chave === chave ? identificacoes : undefined;
  const identificando = !!idsUnidades && consultaImeis > 0 && !identificacao;
  const podeConsultarImeis = !!idsUnidades && (!identificacao || identificacao.incompletas > 0);

  useEffect(() => {
    if (!consultaImeis || !idsUnidades || !produtoId) return;
    const controller = new AbortController();
    consultarImeisDasPecas(empresaId, filialId, produtoId, idsUnidades.split(","), controller.signal).then(
      resultado => { if (!controller.signal.aborted) setIdentificacoes({ chave, ...resultado }); },
      () => { if (!controller.signal.aborted) setIdentificacoes({ chave, imeis: new Map(), incompletas: idsUnidades.split(",").length }); },
    );
    return () => controller.abort();
  }, [chave, consultaImeis, empresaId, filialId, idsUnidades, produtoId]);

  useEffect(() => {
    if (formulario) formularioAtivo.current?.focus();
  }, [formulario]);

  useEffect(() => {
    if (disabled || formulario || !recuperarFoco.current) return;
    recuperarFoco.current = false;
    const origem = origemFormulario.current;
    const botao = origem?.botao.isConnected ? origem.botao : origem?.referencia === "estorno" ? botaoEstorno.current : null;
    if (botao && !botao.disabled) botao.focus();
    else linha.current?.focus();
  }, [disabled, formulario]);

  const identificarUnidade = (unidadeId: string) => identificacao?.imeis.get(unidadeId) ?? unidadeId;
  const identificarUnidades = (unidades: string[]) => identificacao ? unidades.map(identificarUnidade).join(" · ") : unidades.length;
  const abrir = (referencia: string, botao: HTMLButtonElement) => {
    setFormulario(formulario === referencia ? null : referencia);
    origemFormulario.current = { botao, referencia };
    if (idsUnidades && !consultaImeis) setConsultaImeis(1);
  };
  const fechar = () => {
    recuperarFoco.current = true;
    setFormulario(null);
  };
  const formProps = { produtoNome: item.produtoNome, numeroVersao: item.numeroVersao, filialId, disabled, revision, preparar, fechar, identificarUnidade, identificando };
  const saldoEstornavel = item.quantidadeAplicada;
  const elegiveisEstorno = historico ? unidadesRestantes(historico.unidadesIds, historico.estornos.flatMap(estorno => estorno.unidadesIds), saldoEstornavel) : null;
  const fields = [
    { label: "Local", value: item.localDescricao },
    { label: "Quantidade aplicada", value: item.quantidadeAplicada },
    { label: "Estornada", value: item.quantidadeEstornada },
    { label: "Devolvida ao estoque", value: item.quantidadeDevolvida },
    { label: "Inapta", value: item.quantidadeInapta },
    { label: "Pendente de conferência", value: item.quantidadePendente },
    { label: "Versão autorizada", value: item.numeroVersao },
    { label: "Data e hora", value: formatarData(item.ocorridoEm) },
  ];

  return <li ref={linha} tabIndex={-1} className="px-4 xl:py-4">
    <ResponsiveRecordContent title={item.produtoNome} fields={fields} desktop={<>
      <p className="font-semibold">{item.produtoNome} · {item.localDescricao}</p>
      <p>Aplicada: {item.quantidadeAplicada} · Estornada: {item.quantidadeEstornada} · Devolvida: {item.quantidadeDevolvida} · Inapta: {item.quantidadeInapta} · Pendente de conferência: {item.quantidadePendente}</p>
      <p>Versão {item.numeroVersao} · {formatarData(item.ocorridoEm)}</p>
    </>} />

    {historico && <div className="space-y-3 pb-4 text-sm xl:pb-0 xl:pt-3">
      {idsUnidades && <p className="wrap-anywhere">Unidades utilizadas: {identificarUnidades(historico.unidadesIds)}</p>}
      {historico.estornos.length > 0 && <ul aria-label={`Estornos de ${item.produtoNome}`} className="divide-y divide-line border-t border-line">
        {historico.estornos.map(estorno => {
          const elegiveis = unidadesRestantes(estorno.unidadesIds, estorno.conferencias.flatMap(conferencia => conferencia.unidadesIds), estorno.quantidadePendente);
          const estornoFields = [
            { label: "Data e hora", value: formatarData(estorno.ocorridoEm) },
            { label: "Pendente", value: estorno.quantidadePendente },
            { label: "Devolvida", value: estorno.quantidadeDevolvida },
            { label: "Inapta", value: estorno.quantidadeInapta },
            { label: "Motivo", value: estorno.motivo, fullWidth: true },
            ...(estorno.unidadesIds.length ? [{ label: "Unidades estornadas", value: identificarUnidades(estorno.unidadesIds), fullWidth: true }] : []),
          ];
          return <li key={estorno.id} className="space-y-3 py-4 pl-4">
            <RecordCardContent title={`Estorno de ${estorno.quantidade}`} fields={estornoFields} />
            {estorno.conferencias.length > 0 && <ul aria-label="Conferências físicas" className="divide-y divide-line border-t border-line">
              {estorno.conferencias.map(conferencia => <li key={conferencia.id} className="py-4 pl-4">
                <RecordCardContent title={conferencia.condicao === "APTA" ? "Apta para reposição" : "Inapta para reposição"} fields={[
                  { label: "Quantidade", value: conferencia.quantidade },
                  { label: "Data e hora", value: formatarData(conferencia.ocorridoEm) },
                  ...(conferencia.unidadesIds.length ? [{ label: "Unidades conferidas", value: identificarUnidades(conferencia.unidadesIds), fullWidth: true }] : []),
                  ...(conferencia.observacao ? [{ label: "Observação", value: conferencia.observacao, fullWidth: true }] : []),
                ]} />
              </li>)}
            </ul>}
            {estorno.totalConferencias > estorno.conferencias.length && <p>Exibindo {estorno.conferencias.length} de {estorno.totalConferencias} conferências.</p>}
            {podeCorrigir && estorno.quantidadePendente > 0 && <div className="flex w-full flex-wrap gap-3">
              {elegiveis?.length === 0 ? <p>O histórico disponível não identifica todas as unidades pendentes de conferência.</p> :
                <RecordActions record={`estorno de ${item.produtoNome}`} actions={[{
                  label: "Conferir peças estornadas", disabled, expanded: formulario === estorno.id,
                  controls: formulario === estorno.id ? `${id}-${estorno.id}` : undefined,
                  onAction: origem => abrir(estorno.id, origem),
                }]} />}
            </div>}
            {podeCorrigir && formulario === estorno.id && <div id={`${id}-${estorno.id}`} ref={formularioAtivo} tabIndex={-1} className="rounded-control focus-visible:outline-2 focus-visible:outline-focus">
              <OsPartCorrectionForm {...formProps} tipo="conferencia-peca" referenciaId={estorno.id} maximo={estorno.quantidadePendente} unidadesElegiveis={elegiveis} />
            </div>}
          </li>;
        })}
      </ul>}
      {historico.totalEstornos > historico.estornos.length && <p>Exibindo {historico.estornos.length} de {historico.totalEstornos} estornos.</p>}
      {!!identificacao?.incompletas && <p role="alert">Não foi possível consultar a identificação de todas as unidades.</p>}
      {podeCorrigir && saldoEstornavel > 0 && elegiveisEstorno?.length === 0 &&
        <p>O histórico disponível não identifica todas as unidades elegíveis para estorno.</p>}
      <RecordActions record={item.produtoNome} primaryButtonRef={podeConsultarImeis ? undefined : botaoEstorno} actions={[
        podeConsultarImeis && {
          label: consultaImeis ? "Consultar IMEIs novamente" : "Consultar IMEIs",
          loading: identificando, disabled, onAction: () => setConsultaImeis(n => n + 1),
        },
        podeCorrigir && saldoEstornavel > 0 && elegiveisEstorno?.length !== 0 && {
          label: "Estornar peça", destructive: true, disabled, expanded: formulario === "estorno",
          controls: formulario === "estorno" ? `${id}-estorno` : undefined,
          onAction: origem => abrir("estorno", origem),
        },
      ]} />
      {podeCorrigir && formulario === "estorno" && <div id={`${id}-estorno`} ref={formularioAtivo} tabIndex={-1} className="rounded-control focus-visible:outline-2 focus-visible:outline-focus">
        <OsPartCorrectionForm {...formProps} tipo="estorno-peca" referenciaId={item.usoId} maximo={saldoEstornavel} unidadesElegiveis={elegiveisEstorno} />
      </div>}
    </div>}
  </li>;
}
