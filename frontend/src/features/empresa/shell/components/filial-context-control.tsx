"use client";

import { useToast } from "@/components/ui/toast";
import { useFeedbackState } from "@/components/ui/use-feedback-state";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import type { IdentidadeAutenticada } from "@/features/session/model/session";
import type { FilialAtiva } from "../model/filial-context";
import {
  FilialContextRequestError,
  listarFiliaisAtivas,
  validarFilialAtiva,
} from "../services/filial-context-service";

type AdminView =
  | { status: "loading" }
  | { status: "ready"; filiais: readonly FilialAtiva[] }
  | { status: "error" };

function selectedFilialId(
  requested: string,
  filiais: readonly FilialAtiva[],
): string {
  return filiais.some(({ id }) => id === requested) ? requested : "";
}

export function FilialContextControl({
  identity,
}: {
  identity: IdentidadeAutenticada;
}) {
  const notify = useToast();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedFilialId = searchParams.get("filialId") ?? "";
  const [view, setView] = useState<AdminView>(() => identity.filiaisAtivas
    ? { status: "ready", filiais: identity.filiaisAtivas }
    : { status: "loading" });
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useFeedbackState<string | null>(null, "error");

  useEffect(() => {
    if (identity.perfil !== "ADMINISTRADOR" || !identity.empresaId) return;
    if (identity.filiaisAtivas && retry === 0) return;
    const controller = new AbortController();
    listarFiliaisAtivas(identity.empresaId, controller.signal).then(
      (filiais) => { if (!controller.signal.aborted) setView({ status: "ready", filiais }); },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof FilialContextRequestError &&
          error.kind === "unauthenticated") {
          router.replace("/login");
          return;
        }
        setView({ status: "error" });
      },
    );
    return () => controller.abort();
  }, [identity.empresaId, identity.perfil, identity.filiaisAtivas, retry, router]);

  useEffect(() => {
    if (identity.perfil !== "OPERACIONAL" || !searchParams.has("filialId")) return;
    const params = new URLSearchParams(searchParams.toString());
    params.delete("filialId");
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [identity.perfil, pathname, router, searchParams]);

  const currentFilialId = useMemo(
    () => view.status === "ready"
      ? selectedFilialId(requestedFilialId, view.filiais)
      : "",
    [requestedFilialId, view],
  );

  useEffect(() => {
    if (identity.perfil !== "ADMINISTRADOR" || view.status !== "ready" ||
      !requestedFilialId || currentFilialId) return;
    const params = new URLSearchParams(searchParams.toString());
    params.delete("filialId");
    params.delete("pagina");
    params.delete("historicoPagina");
    params.delete("localPagina");
    params.delete("produtoId");
    params.delete("localId");
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname);
  }, [
    currentFilialId,
    identity.perfil,
    pathname,
    requestedFilialId,
    router,
    searchParams,
    view.status,
  ]);

  function replaceContext(filialId: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (filialId) params.set("filialId", filialId);
    else params.delete("filialId");
    params.delete("pagina");
    params.delete("historicoPagina");
    params.delete("localPagina");
    params.delete("produtoId");
    params.delete("localId");
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname);
  }

  async function changeContext(nextFilialId: string) {
    if (!identity.empresaId || busy || nextFilialId === currentFilialId) return;
    setMessage(null);
    if (!nextFilialId) {
      replaceContext("");
      return;
    }
    setBusy(true);
    try {
      const context = await validarFilialAtiva(identity.empresaId, nextFilialId);
      if (context.usuarioId !== identity.usuarioId || context.perfil !== identity.perfil) {
        throw new FilialContextRequestError("unavailable");
      }
      replaceContext(nextFilialId);
      notify({ type: "info", title: "Filial alterada", message: "O contexto de trabalho foi atualizado." });
    } catch (error) {
      if (error instanceof FilialContextRequestError &&
        error.kind === "unauthenticated") {
        notify({ type: "error", title: "Sessão encerrada", message: "Entre novamente para continuar esta operação." });
        router.replace("/login");
      } else if (error instanceof FilialContextRequestError &&
        error.kind === "forbidden") {
        setMessage("A filial não está mais disponível para este acesso.");
        setView({ status: "loading" });
        setRetry((value) => value + 1);
      } else {
        setMessage("Não foi possível trocar a filial.");
      }
    } finally {
      setBusy(false);
    }
  }

  if (identity.perfil === "OPERACIONAL") {
    return (
      <div
        aria-label="Filial vinculada"
        className="min-w-0 w-20 text-right sm:w-36 md:w-48"
        role="group"
      >
        <p className="text-xs text-muted">Filial vinculada</p>
        <p className="truncate text-sm font-semibold text-ink" title={identity.filialId ?? undefined}>
          {identity.filiaisAtivas?.find(filial => filial.id === identity.filialId)?.nome ?? identity.filialId}
        </p>
      </div>
    );
  }

  if (view.status === "error") {
    return (
      <div className="flex items-center gap-1" role="alert">
        <span className="hidden text-xs text-danger sm:inline">Filiais indisponíveis</span>
        <Button
          aria-label="Tentar carregar filiais novamente"
          onClick={() => {
            setView({ status: "loading" });
            setRetry((value) => value + 1);
          }}
          size="icon"
          variant="secondary"
        >
          <Icon name="refresh" className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  return (
    <div className="min-w-0">
      <label className="sr-only" htmlFor="active-branch">Contexto de filial</label>
      <select
        aria-busy={busy || view.status === "loading" || undefined}
        aria-describedby={message ? "active-branch-error" : undefined}
        className="select-control w-32 sm:w-56"
        disabled={busy || view.status === "loading"}
        id="active-branch"
        onChange={(event) => void changeContext(event.target.value)}
        value={currentFilialId}
      >
        <option value="">
          {view.status === "loading" ? "Carregando filiais…" : "Todas as filiais"}
        </option>
        {view.status === "ready" && view.filiais.map((filial) => (
          <option key={filial.id} value={filial.id}>{filial.nome}</option>
        ))}
      </select>
      {message && (
        <p
          className="w-32 truncate pt-0.5 text-xs text-danger sm:w-56"
          id="active-branch-error"
          role="alert"
          title={message}
        >
          {message}
        </p>
      )}
    </div>
  );
}
