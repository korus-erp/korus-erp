"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { alteracoesDoLote, dependenciasDoLote, type ConfiguracaoModular, type Impedimento, type RascunhoModular } from "../model/modulos-empresa";
import { configurarModulos, ModulosRequestError } from "../services/modulos-empresa-service";

export function ModulosEmpresaSection({ empresaId }: { empresaId: string }) {
  const [config, setConfig] = useState<ConfiguracaoModular | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erroConsulta, setErroConsulta] = useState("");
  const [revisao, setRevisao] = useState(0);
  const [rascunho, setRascunho] = useState<RascunhoModular>({});
  const [aberto, setAberto] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erroEnvio, setErroEnvio] = useState("");
  const [conflito, setConflito] = useState(false);
  const envio = useRef<AbortController | null>(null);
  const router = useRouter();
  const notificar = useToast();

  useEffect(() => {
    const controle = new AbortController();
    configurarModulos(empresaId, undefined, controle.signal).then((resposta) => {
      if (controle.signal.aborted) return;
      setConfig(resposta);
      setCarregando(false);
    }, (erro: unknown) => {
      if (controle.signal.aborted) return;
      if (erro instanceof ModulosRequestError && erro.status === 401) router.replace("/login");
      setErroConsulta(erro instanceof ModulosRequestError ? erro.message : "Tente carregar novamente.");
      setCarregando(false);
    });
    return () => controle.abort();
  }, [empresaId, revisao, router]);

  useEffect(() => () => envio.current?.abort(), []);

  const modulos = config?.modulos ?? [];
  const alteracoes = alteracoesDoLote(modulos, rascunho);
  const dependencias = dependenciasDoLote(modulos, rascunho);
  const rotulos = new Map(modulos.map(({ codigo, rotulo }) => [codigo, rotulo]));
  const podeRevisar = !!config && alteracoes.length > 0 && dependencias.length === 0;
  const mudaOs = alteracoes.some(({ codigo }) => codigo === "ORDENS_SERVICO");

  function recarregar() {
    setCarregando(true);
    setErroConsulta("");
    setConfig(null);
    setRevisao((atual) => atual + 1);
  }

  async function salvar() {
    if (!config || !podeRevisar || envio.current) return;
    const controle = new AbortController();
    envio.current = controle;
    setErroEnvio("");
    setSalvando(true);
    try {
      const confirmada = await configurarModulos(empresaId, {
        versaoEsperada: config.versao, alteracoes,
      }, controle.signal);
      if (controle.signal.aborted) return;
      setConfig(confirmada);
      setRascunho({});
      setConflito(false);
      setAberto(false);
      notificar({ type: "success", title: "Configuração atualizada", message: "As alterações da empresa foram salvas." });
    } catch (erro) {
      if (controle.signal.aborted) return;
      if (erro instanceof ModulosRequestError && erro.status === 401) router.replace("/login");
      if (erro instanceof ModulosRequestError && erro.status === 409) {
        setConflito(true);
        setAberto(false);
        setRascunho({});
        recarregar();
        notificar({ type: "warning", title: "Configuração alterada", message: "Revise a versão atual antes de confirmar um novo lote." });
      } else {
        setErroEnvio(erro instanceof ModulosRequestError ? erro.message : "Não foi possível salvar. Tente novamente.");
      }
    } finally {
      envio.current = null;
      if (!controle.signal.aborted) setSalvando(false);
    }
  }

  function descrever(impedimento: Impedimento) {
    if (impedimento.tipo === "INDISPONIVEL") return "Indisponível no produto.";
    const rotulo = rotulos.get(impedimento.codigo) ?? impedimento.codigo;
    return impedimento.tipo === "DEPENDENCIA_DESABILITADA"
      ? `Ativação exige ${rotulo} habilitado.`
      : `Desativação exige ${rotulo} desabilitado.`;
  }

  return (
    <Card className="space-y-5 p-5 sm:p-6">
      <section aria-labelledby="modulos-empresa-titulo" className="space-y-5">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="modulos-empresa-titulo" className="text-xl font-semibold text-ink">Módulos da empresa</h2>
            <p className="mt-1 text-sm text-muted">A configuração vale para todas as filiais desta empresa.</p>
          </div>
          {config && <Badge tone="info">Versão {config.versao}</Badge>}
        </header>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-surface-secondary p-4">
          <div>
            <h3 className="font-semibold text-ink">Fundação obrigatória</h3>
            <p className="mt-1 text-sm text-muted">Acesso, empresas, filiais, usuários e auditoria.</p>
          </div>
          <Badge tone="success">Sempre habilitada</Badge>
        </div>
        {conflito && <p role="alert" className="rounded-control border border-warning p-3 text-sm text-ink">
          A versão mudou. Revise a configuração atualizada, selecione novamente as alterações e confirme um novo lote.
        </p>}
        {carregando && <LoadingState spinnerOnly message="Carregando módulos da empresa…" />}
        {erroConsulta && <ErrorState title="Não foi possível carregar os módulos" description={erroConsulta} onRetry={recarregar} />}
        {config && <>
          <ul className="divide-y divide-line rounded-control border border-line">
            {modulos.map((modulo) => {
              const proposto = rascunho[modulo.codigo] ?? modulo.habilitado;
              const identificador = `modulo-${modulo.codigo}`;
              const impedimentos = [...modulo.impedimentosAtivacao, ...modulo.impedimentosDesativacao];
              return <li key={modulo.codigo} className="grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div id={identificador} className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-ink">{modulo.rotulo}</h3>
                    <Badge tone={modulo.habilitado ? "success" : "neutral"}>{modulo.habilitado ? "Habilitado" : "Desabilitado"}</Badge>
                    <Badge tone={modulo.disponivel ? "info" : "warning"}>{modulo.disponivel ? "Disponível" : "Indisponível"}</Badge>
                  </div>
                  <p className="text-sm text-muted">Dependências obrigatórias: {modulo.dependencias.length ?
                    modulo.dependencias.map((codigo) => rotulos.get(codigo) ?? codigo).join(", ") : "Fundação"}</p>
                  {impedimentos.map((impedimento) => <p key={descrever(impedimento)} className="text-sm text-muted">{descrever(impedimento)}</p>)}
                </div>
                <Label className="flex min-h-11 items-center gap-2">
                  <Checkbox role="switch" aria-label={`Habilitar ${modulo.rotulo}`} aria-describedby={identificador}
                    checked={proposto} disabled={!modulo.disponivel || salvando}
                    onChange={(evento) => {
                      const habilitado = evento.target.checked;
                      setRascunho((anterior) => ({ ...anterior, [modulo.codigo]: habilitado }));
                    }} />
                  {proposto ? "Habilitar" : "Desabilitar"}
                </Label>
              </li>;
            })}
          </ul>
          {dependencias.length > 0 && <div role="status" className="rounded-control border border-warning p-3 text-sm">
            <p className="font-semibold">Revise as dependências do lote</p>
            <ul className="mt-1 list-disc pl-5">
              {dependencias.map(({ dependente, requisito }) => <li key={`${dependente}:${requisito}`}>
                {rotulos.get(dependente)} exige {rotulos.get(requisito)} habilitado.
              </li>)}
            </ul>
          </div>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p aria-live="polite" className="text-sm text-muted">
              {alteracoes.length === 0 ? "Nenhuma alteração selecionada" : `${alteracoes.length} alteração(ões) selecionada(s)`}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" disabled={!alteracoes.length || salvando} onClick={() => setRascunho({})}>Descartar seleção</Button>
              <Button disabled={!podeRevisar || salvando} onClick={() => { setErroEnvio(""); setAberto(true); }}>Revisar alterações</Button>
            </div>
          </div>
        </>}
      </section>
      <Dialog open={aberto} onOpenChange={(open) => { if (!salvando) setAberto(open); }}>
        <DialogContent closeDisabled={salvando}>
          <DialogHeader>
            <DialogTitle>Confirmar alterações dos módulos</DialogTitle>
            <DialogDescription>As sessões existentes preservam suas capacidades. Cada usuário recebe a nova configuração no próximo login.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4" aria-busy={salvando}>
              <ul className="space-y-1 text-sm">
                {alteracoes.map(({ codigo, habilitado }) => <li key={codigo}>
                  <strong>{habilitado ? "Habilitar" : "Desabilitar"}</strong> {rotulos.get(codigo)}
                </li>)}
              </ul>
              {alteracoes.some(({ habilitado }) => !habilitado) && <p className="text-sm text-muted">A desativação preserva registros e operações pendentes.</p>}
              {mudaOs && <p className="text-sm text-ink">Links públicos de Ordens de Serviço passam a seguir a nova configuração assim que o lote é salvo. A reativação respeita a validade e o estado de cada link.</p>}
              {erroEnvio && <p role="alert" className="text-sm text-danger">{erroEnvio}</p>}
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" disabled={salvando} onClick={() => setAberto(false)}>Voltar para revisão</Button>
            <Button loading={salvando} disabled={!podeRevisar} onClick={() => void salvar()}>Confirmar alterações</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
