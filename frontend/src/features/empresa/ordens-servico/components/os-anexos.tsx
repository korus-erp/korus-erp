"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { ResponsiveRecordContent } from "@/components/ui/record-card";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { gerarUuid } from "@/lib/uuid";

const etapas = {
  RECEPCAO: "Recepção",
  DIAGNOSTICO: "Diagnóstico",
  TERCEIRIZACAO: "Terceirização",
  ENTREGA: "Entrega",
};
type Etapa = keyof typeof etapas;
type Anexo = {
  id: string;
  etapa: Etapa;
  mime: string;
  tamanho: number;
  estado: string;
  criadoEm: string;
  compressaoComPerdas?: boolean;
};
const formatos: Record<string, string> = {
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  pdf: "application/pdf",
};
const erro = (status: number) =>
  (
    ({
      400: "Confira o formato, a integridade do arquivo e a etapa.",
      401: "Sua sessão expirou.",
      403: "Acesso indisponível nesta filial.",
      409: "A vaga ou a solicitação já está em uso. Atualize a lista.",
      410: "O envio anterior foi encerrado. Você pode iniciar um novo envio.",
      413: "O arquivo ultrapassa 10 MB.",
      422: "Não foi possível processar o arquivo dentro dos limites de tamanho e recursos.",
      503: "Não foi possível acessar o armazenamento de arquivos. Tente novamente em instantes.",
      429: "Há envios em andamento ou o limite de frequência foi atingido. Tente novamente em instantes.",
    }) as Record<number, string>
  )[status] ??
  "Não foi possível concluir a operação. Atualize a lista antes de tentar novamente.";

export function OsAnexos({
  osId,
  filialId,
  encerrada = false,
  administrador = false,
}: {
  osId: string;
  filialId: string;
  encerrada?: boolean;
  administrador?: boolean;
}) {
  const base = `/api/empresa/ordens-servico/${osId}/anexos`,
    query = `?filialId=${encodeURIComponent(filialId)}`;
  const [itens, setItens] = useState<Anexo[] | null>(null),
    [etapa, setEtapa] = useState<Etapa>("RECEPCAO");
  const [file, setFile] = useState<File | null>(null),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [remover, setRemover] = useState<Anexo | null>(null),
    [motivo, setMotivo] = useState("");
  const input = useRef<HTMLInputElement>(null),
    lock = useRef(false),
    chave = useRef(""),
    revision = useRef(0);
  const atualizar = useCallback(
    async (signal?: AbortSignal) => {
      const version = ++revision.current;
      setLoading(true);
      setError("");
      try {
        const res = await fetch(base + query, { cache: "no-store", signal });
        if (!res.ok) throw new Error(erro(res.status));
        const lista: Anexo[] = await res.json();
        if (!signal?.aborted && version === revision.current) setItens(lista);
      } catch (e) {
        if (!signal?.aborted && version === revision.current)
          setError(e instanceof Error ? e.message : erro(503));
      } finally {
        if (!signal?.aborted && version === revision.current) setLoading(false);
      }
    },
    [base, query],
  );
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => void atualizar(controller.signal), 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [atualizar]);
  const pendente = itens?.some((i) => i.estado !== "ATIVO");
  useEffect(() => {
    if (pendente && !busy) {
      const timer = setInterval(() => void atualizar(), 15000);
      return () => clearInterval(timer);
    }
  }, [atualizar, pendente, busy]);
  async function enviar(event: FormEvent) {
    event.preventDefault();
    if (!file || lock.current || encerrada) return;
    if (!file.size || file.size > 10_000_000) {
      setError("Escolha um arquivo entre 1 byte e 10 MB.");
      return;
    }
    const ext = file.name.split(".").at(-1)?.toLowerCase() ?? "";
    if (!Object.hasOwn(formatos, ext) || formatos[ext] !== file.type) {
      setError("Escolha um JPG, PNG, WebP ou PDF com o tipo correspondente.");
      return;
    }
    lock.current = true;
    setBusy(true);
    setNotice("Processando o arquivo…");
    setError("");
    chave.current ||= gerarUuid();
    try {
      const body = new FormData();
      body.set("etapa", etapa);
      body.set("chaveIdempotencia", chave.current);
      body.set("arquivo", file);
      const res = await fetch(base + query, {
        method: "POST",
        body,
        cache: "no-store",
      });
      if (!res.ok) {
        if (res.status === 410) chave.current = "";
        throw new Error(erro(res.status));
      }
      const resultado: Anexo = await res.json();
      chave.current = "";
      setFile(null);
      if (input.current) input.current.value = "";
      setNotice(
        res.status === 202
          ? "O envio anterior ainda está em processamento."
          : resultado.compressaoComPerdas
            ? "Anexo adicionado com compressão JPEG com perdas (qualidade 92)."
            : "Anexo adicionado.",
      );
      await atualizar();
    } catch (e) {
      setNotice("");
      setError(e instanceof Error ? e.message : erro(503));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function excluir() {
    if (!remover || !motivo.trim() || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`${base}/${remover.id}${query}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ justificativa: motivo }),
        cache: "no-store",
      });
      if (!res.ok) throw new Error(erro(res.status));
      setNotice(
        res.status === 202
          ? "Exclusão pendente de confirmação no armazenamento."
          : "Anexo excluído.",
      );
      setRemover(null);
      setMotivo("");
      await atualizar();
    } catch (e) {
      setError(e instanceof Error ? e.message : erro(503));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const cheio = (itens?.length ?? 0) >= 15;
  return (
    <Card className="space-y-4 p-4">
      <h2 className="text-lg font-semibold">Fotos e anexos</h2>
      {itens && (
        <p>
          {itens.filter((i) => i.estado === "ATIVO").length} de 15 anexos ativos
          {pendente ? " · Há vagas reservadas por operações pendentes." : ""}
        </p>
      )}
      {loading && <p role="status">Carregando anexos…</p>}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {cheio && <p>Todas as 15 vagas estão ocupadas.</p>}
      {encerrada && (
        <p>
          OS encerrada: novos anexos não são permitidos.{" "}
          {administrador
            ? "A exclusão excepcional exige justificativa e respeito às obrigações de conservação de evidências."
            : "Somente administradores podem excluir anexos excepcionalmente."}
        </p>
      )}
      {!encerrada && (
        <form onSubmit={enviar} className="space-y-3" aria-busy={busy}>
          <label className="block">
            Etapa{" "}
            <select
              className="cursor-pointer rounded-control border border-line p-2 focus-visible:outline disabled:cursor-not-allowed"
              value={etapa}
              disabled={busy}
              onChange={(e) => {
                setEtapa(e.target.value as Etapa);
                chave.current = "";
              }}
            >
              {Object.entries(etapas).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            Arquivo de até 10 MB
            <Input
              ref={input}
              type="file"
              accept=".jpg,.jpeg,.png,.webp,.pdf"
              disabled={busy || cheio}
              onChange={(e) => {
                chave.current = "";
                setFile(e.target.files?.[0] ?? null);
              }}
            />
          </label>
          <Button type="submit" disabled={busy || cheio || !file || !itens}>
            Enviar anexo
          </Button>
        </form>
      )}
      <Button
        variant="secondary"
        disabled={busy || loading}
        onClick={() => void atualizar()}
      >
        Atualizar lista de anexos
      </Button>
      {!loading && itens?.length === 0 && <p>Nenhum anexo nesta OS.</p>}
      {Object.entries(etapas).map(([k, v]) => {
        const grupo = itens?.filter((i) => i.etapa === k);
        if (!grupo?.length) return null;
        return (
          <section key={k}>
            <h3 className="font-semibold">{v}</h3>
            <ul className="divide-y divide-line">
              {grupo.map((i) => {
                const data = new Date(i.criadoEm).toLocaleString("pt-BR");
                const tamanho = i.tamanho.toLocaleString("pt-BR") + " bytes";
                const actions =
                  i.estado === "ATIVO" ? (
                    <div className="flex flex-wrap items-center gap-4">
                      {i.mime !== "application/pdf" && (
                        <a
                          className="inline-flex min-h-11 items-center underline focus-visible:outline"
                          href={`${base}/${i.id}/visualizar${query}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Visualizar em nova aba
                        </a>
                      )}
                      <a
                        className="inline-flex min-h-11 items-center underline focus-visible:outline"
                        href={`${base}/${i.id}/download${query}`}
                      >
                        Baixar
                      </a>
                      {(!encerrada || administrador) && (
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() => {
                            setRemover(i);
                            setMotivo("");
                          }}
                        >
                          Excluir
                        </Button>
                      )}
                    </div>
                  ) : (
                    <p>
                      {i.estado === "PENDENTE_EXCLUSAO"
                        ? "Exclusão pendente"
                        : "Processamento pendente"}
                    </p>
                  );
                return (
                  <li key={i.id} className="px-4 xl:py-3">
                    <ResponsiveRecordContent
                      title={i.mime}
                      titleLabel="Formato"
                      fields={[
                        { label: "Tamanho", value: tamanho },
                        { label: "Adicionado em", value: data },
                        ...(i.compressaoComPerdas
                          ? [{ label: "Compressão", value: "Com perdas" }]
                          : []),
                      ]}
                      actions={actions}
                      desktop={
                        <>
                          <p>
                            {i.mime} · {tamanho} · {data}
                          </p>
                          {i.compressaoComPerdas && (
                            <p>Imagem com compressão com perdas.</p>
                          )}
                          {actions}
                        </>
                      }
                    />
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      <Dialog
        open={!!remover}
        onOpenChange={(open) => {
          if (!open && !busy) setRemover(null);
        }}
      >
        <DialogContent>
          <DialogTitle>
            Excluir anexo de {remover && etapas[remover.etapa]}?
          </DialogTitle>
          <DialogDescription>
            O arquivo será removido definitivamente do armazenamento da OS. A
            justificativa ficará registrada.
          </DialogDescription>
          <label>
            Justificativa
            <Textarea
              value={motivo}
              maxLength={500}
              disabled={busy}
              onChange={(e) => setMotivo(e.target.value)}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <DialogFooter>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => setRemover(null)}
            >
              Cancelar
            </Button>
            <Button
              disabled={busy || !motivo.trim()}
              onClick={() => void excluir()}
            >
              Confirmar exclusão
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
