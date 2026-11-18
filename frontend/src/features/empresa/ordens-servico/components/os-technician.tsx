"use client";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { listarOperacionais } from "@/features/empresa/usuarios/services/operacionais-http";
import type { OperacionaisPage } from "@/features/empresa/usuarios/model/operacional";
import type { Detalhe } from "../model/os";
import { OperationForm, selectClass, type PrepararOperacao } from "./os-operation-form";

export function OsTechnician({ data, filialId, administrador, tecnico, disabled, preparar }: { data: Detalhe; filialId: string; administrador: boolean; tecnico: boolean; disabled: boolean; preparar: PrepararOperacao }) {
  const [usuarios, setUsuarios] = useState<OperacionaisPage | null>(null);
  const [busca, setBusca] = useState("");
  const [usuarioId, setUsuarioId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [externo, setExterno] = useState("");
  const [prestador, setPrestador] = useState("");
  const [conferencia, setConferencia] = useState("");
  const search = async (pagina: number) => {
    setLoading(true); setError(""); setUsuarioId("");
    try { setUsuarios(await listarOperacionais(data.empresaId, filialId, { busca, estado: "ATIVA", pagina, limite: 20 })); }
    catch { setUsuarios(null); setError("Não foi possível consultar os técnicos desta filial. Tente novamente."); }
    finally { setLoading(false); }
  };
  const terceirizacoes = data.propostaVigente?.terceirizacoes ?? [];
  const autorizada = data.propostaVigente?.situacao === "AUTORIZADA";
  return <Card className="space-y-4 p-4 sm:p-5"><h2 className="text-lg font-semibold">Técnico e terceirização</h2>
    <p className="break-all">Técnico atribuído: {data.tecnicoUsuarioId ?? "Nenhum técnico atribuído"}</p>
    {administrador && data.situacao !== "ENCERRADA" && <div className="space-y-3">
      <form className="flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); if (!loading && !disabled) void search(1); }}><label className="min-w-0 flex-1 text-sm font-medium">Buscar técnico da filial<Input value={busca} maxLength={100} disabled={disabled || loading} onChange={e => setBusca(e.target.value)} /></label><Button type="submit" loading={loading} disabled={disabled}>Buscar técnicos</Button></form>
      {error && <p role="alert">{error}</p>}
      {usuarios && <><OperationForm disabled={disabled || loading} submitDisabled={!usuarios.itens.some(u => u.id === usuarioId && u.habilitada)} action="Atribuir técnico" onReview={() => preparar({ tipo: "tecnico", input: { usuarioId } }, "Atribuir técnico", "O usuário selecionado passará a ser o responsável técnico desta OS.", usuarios.itens.find(u => u.id === usuarioId)?.nome)}>
        <label className="block text-sm font-medium">Técnico da filial<select className={selectClass} value={usuarioId} onChange={e => setUsuarioId(e.target.value)}><option value="">Selecione</option>{usuarios.itens.filter(u => u.habilitada).map(u => <option key={u.id} value={u.id}>{u.nome}</option>)}</select></label>
      </OperationForm>{!usuarios.itens.length && <p>Nenhum técnico ativo encontrado.</p>}<div className="flex flex-wrap gap-3"><Button variant="secondary" disabled={disabled || loading || usuarios.pagina <= 1} onClick={() => void search(usuarios.pagina - 1)}>Técnicos anteriores</Button><span>Página {usuarios.pagina}</span><Button variant="secondary" disabled={disabled || loading || usuarios.pagina * usuarios.limite >= usuarios.total} onClick={() => void search(usuarios.pagina + 1)}>Próximos técnicos</Button></div></>}
    </div>}
    {tecnico && autorizada && ["AUTORIZADA", "EM_EXECUCAO"].includes(data.situacao) && (terceirizacoes.length ? <OperationForm disabled={disabled} submitDisabled={!terceirizacoes.some(t => t.id === externo)} action="Registrar saída ao prestador" onReview={() => preparar({ tipo: "custodia/saida-terceiro", input: { numeroVersao: data.propostaVigente!.numeroVersao, terceirizacaoId: externo, observacao: prestador } }, "Registrar saída ao prestador", "Registrar a saída física do aparelho sob custódia para executar o escopo externo autorizado.", `${terceirizacoes.find(t => t.id === externo)?.escopo} · Prestador: ${prestador}`)}>
      <label className="block text-sm font-medium">Escopo externo autorizado<select required className={selectClass} value={externo} onChange={e => { setExterno(e.target.value); setPrestador(terceirizacoes.find(t => t.id === e.target.value)?.prestadorAcordado ?? ""); }}><option value="">Selecione o escopo</option>{terceirizacoes.map(t => <option key={t.id} value={t.id}>{t.escopo}{t.prestadorAcordado ? ` · ${t.prestadorAcordado}` : ""}</option>)}</select></label>
      <label className="block text-sm font-medium">Prestador responsável pela saída<Input required maxLength={500} value={prestador} onChange={e => setPrestador(e.target.value)} /></label>
    </OperationForm> : <p>A proposta vigente não registra escopo externo autorizado. Para terceirizar, publique uma nova versão e obtenha a autorização do cliente.</p>)}
    {tecnico && data.situacao === "EM_TERCEIRO" && <OperationForm disabled={disabled} action="Registrar retorno à filial" onReview={() => preparar({ tipo: "custodia/retorno-filial", input: { observacao: conferencia } }, "Registrar retorno à filial", "Confirmar o retorno físico e a conferência do aparelho. A execução retornará à filial.", conferencia)}>
      <label className="block text-sm font-medium">Conferência do retorno<Textarea required maxLength={500} value={conferencia} onChange={e => setConferencia(e.target.value)} /></label>
    </OperationForm>}
  </Card>;
}
