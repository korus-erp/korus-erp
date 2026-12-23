"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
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
  renderShell,
}: {
  identity: IdentidadeAutenticada;
  renderShell?: (control: ReactNode, ready: boolean, error: string | null) => ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedFilialId = searchParams.get("filialId") ?? "";
  const explicitAllFiliais = searchParams.get("contextoFiliais") === "todas";
  const [view, setView] = useState<AdminView>(() =>
    identity.filiaisAtivas
      ? { status: "ready", filiais: identity.filiaisAtivas }
      : { status: "loading" },
  );
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [automaticCompleted, setAutomaticCompleted] = useState<string | null>(
    null,
  );
  const [automaticNavigating, startAutomaticNavigation] = useTransition();
  const manualRequest = useRef<AbortController | null>(null);
  const routeQuery = searchParams.toString();

  useLayoutEffect(() => () => {
    manualRequest.current?.abort();
  }, [pathname, routeQuery, identity.usuarioId, identity.empresaId, identity.perfil]);

  useEffect(() => {
    if (identity.perfil !== "ADMINISTRADOR" || !identity.empresaId) return;
    if (identity.filiaisAtivas && retry === 0) return;
    const controller = new AbortController();
    listarFiliaisAtivas(identity.empresaId, controller.signal).then(
      (filiais) => {
        if (!controller.signal.aborted) setView({ status: "ready", filiais });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (
          error instanceof FilialContextRequestError &&
          error.kind === "unauthenticated"
        ) {
          router.replace("/login");
          return;
        }
        setView({ status: "error" });
      },
    );
    return () => controller.abort();
  }, [
    identity.empresaId,
    identity.perfil,
    identity.filiaisAtivas,
    retry,
    router,
  ]);

  useEffect(() => {
    if (identity.perfil !== "OPERACIONAL" || !searchParams.has("filialId"))
      return;
    const params = new URLSearchParams(searchParams.toString());
    params.delete("filialId");
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, {
      scroll: false,
    });
  }, [identity.perfil, pathname, router, searchParams]);

  const currentFilialId = useMemo(
    () =>
      view.status === "ready"
        ? selectedFilialId(requestedFilialId, view.filiais)
        : "",
    [requestedFilialId, view],
  );
  const contaPessoal = pathname === "/app/minha-conta";
  const automaticKey =
    !contaPessoal &&
    identity.perfil === "ADMINISTRADOR" &&
    !requestedFilialId &&
    !explicitAllFiliais &&
    view.status === "ready" &&
    view.filiais.length === 1
      ? `${identity.empresaId}:${identity.usuarioId}:${pathname}:${routeQuery}:${view.filiais[0].id}`
      : null;
  if (automaticCompleted !== null && automaticCompleted !== automaticKey) {
    setAutomaticCompleted(null);
  }
  const automaticPending = automaticKey !== null &&
    (automaticCompleted !== automaticKey || automaticNavigating);

  useEffect(() => {
    if (
      identity.perfil !== "ADMINISTRADOR" ||
      view.status !== "ready" ||
      !requestedFilialId ||
      currentFilialId
    )
      return;
    const params = new URLSearchParams(searchParams.toString());
    params.delete("filialId");
    params.delete("pagina");
    params.delete("historicoPagina");
    params.delete("localPagina");
    params.delete("produtoId");
    params.delete("localId");
    params.delete("usuarioId");
    params.delete("usuarioFilialId");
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

  const replaceContext = useCallback(
    (filialId: string) => {
      const params = new URLSearchParams(searchParams.toString());
      if (filialId) params.set("filialId", filialId);
      else params.delete("filialId");
      if (filialId) params.delete("contextoFiliais");
      else params.set("contextoFiliais", "todas");
      params.delete("pagina");
      params.delete("historicoPagina");
      params.delete("localPagina");
      params.delete("produtoId");
      params.delete("localId");
      params.delete("usuarioId");
      params.delete("usuarioFilialId");
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname);
    },
    [pathname, router, searchParams],
  );

  const changeContext = useCallback(
    async (nextFilialId: string) => {
      if (
        !identity.empresaId ||
        busy ||
        automaticPending ||
        nextFilialId === currentFilialId
      )
        return;
      setMessage(null);
      if (!nextFilialId) {
        replaceContext("");
        return;
      }
      const controller = new AbortController();
      manualRequest.current = controller;
      setBusy(true);
      try {
        const context = await validarFilialAtiva(
          identity.empresaId,
          nextFilialId,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (
          context.usuarioId !== identity.usuarioId ||
          context.perfil !== identity.perfil
        ) {
          throw new FilialContextRequestError("unavailable");
        }
        replaceContext(nextFilialId);
      } catch (error) {
        if (controller.signal.aborted) return;
        if (
          error instanceof FilialContextRequestError &&
          error.kind === "unauthenticated"
        ) {
          router.replace("/login");
        } else if (
          error instanceof FilialContextRequestError &&
          error.kind === "forbidden"
        ) {
          setMessage("A filial não está mais disponível para este acesso.");
          setView({ status: "loading" });
          setRetry((value) => value + 1);
        } else {
          setMessage("Não foi possível trocar a filial.");
        }
      } finally {
        manualRequest.current = null;
        setBusy(false);
      }
    },
    [
      busy,
      automaticPending,
      currentFilialId,
      identity.empresaId,
      identity.perfil,
      identity.usuarioId,
      replaceContext,
      router,
    ],
  );

  useEffect(() => {
    if (
      identity.perfil !== "ADMINISTRADOR" ||
      requestedFilialId ||
      explicitAllFiliais ||
      view.status !== "ready" ||
      view.filiais.length !== 1
    )
      return;
    if (
      !identity.empresaId ||
      !automaticKey ||
      automaticCompleted === automaticKey
    )
      return;
    const filial = view.filiais[0];
    const controller = new AbortController();
    validarFilialAtiva(identity.empresaId, filial.id, controller.signal)
      .then(
        (context) => {
          if (controller.signal.aborted) return;
          setMessage(null);
          if (
            context.usuarioId !== identity.usuarioId ||
            context.perfil !== identity.perfil
          ) {
            setMessage("Não foi possível selecionar a filial automaticamente.");
            return;
          }
          startAutomaticNavigation(() => replaceContext(filial.id));
        },
        (error: unknown) => {
          if (controller.signal.aborted) return;
          if (
            error instanceof FilialContextRequestError &&
            error.kind === "unauthenticated"
          )
            router.replace("/login");
          else
            setMessage(
              "Não foi possível selecionar a filial automaticamente. Selecione uma filial disponível para tentar novamente.",
            );
        },
      )
      .finally(() => {
        if (!controller.signal.aborted) setAutomaticCompleted(automaticKey);
      });
    return () => controller.abort();
  }, [
    automaticKey,
    automaticCompleted,
    explicitAllFiliais,
    identity.empresaId,
    identity.perfil,
    identity.usuarioId,
    pathname,
    replaceContext,
    requestedFilialId,
    router,
    startAutomaticNavigation,
    view,
  ]);

  const contextReady = contaPessoal || identity.perfil !== "ADMINISTRADOR" || (
    view.status === "ready" && (
      Boolean(currentFilialId) || (!requestedFilialId && (explicitAllFiliais || view.filiais.length !== 1))
    )
  );
  const initializationError = view.status === "error"
    ? "Não foi possível carregar as filiais. Tente novamente no seletor de filial."
    : !automaticPending
      ? message ?? (automaticKey !== null ? "Não foi possível aplicar o contexto de filial. Selecione a filial no cabeçalho para tentar novamente." : null)
      : null;
  function renderControl(control: ReactNode) {
    return renderShell ? renderShell(control, contextReady, initializationError) : control;
  }

  if (contaPessoal) return renderControl(null);
  if (identity.perfil === "OPERACIONAL") {
    return renderControl(
      <div
        aria-label="Filial vinculada"
        className="min-w-0 w-full text-left sm:w-36 sm:text-right md:w-48"
        role="group"
      >
        <p className="text-xs text-[var(--brand-header-foreground,var(--muted))]">Filial vinculada</p>
        <p
          className="truncate text-sm font-semibold"
          title={identity.filialId ?? undefined}
        >
          {identity.filiaisAtivas?.find(
            (filial) => filial.id === identity.filialId,
          )?.nome ?? identity.filialId}
        </p>
      </div>
    );
  }

  if (view.status === "error") {
    return renderControl(
      <div className="flex items-center gap-1" role="alert">
        <span className="hidden rounded-control bg-surface px-1 text-xs text-danger sm:inline">
          Filiais indisponíveis
        </span>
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

  return renderControl(
    <div className="min-w-0">
      <label className="sr-only" htmlFor="active-branch">
        Contexto de filial
      </label>
      <select
        aria-busy={
          busy || automaticPending || view.status === "loading" || undefined
        }
        aria-describedby={message ? "active-branch-error" : undefined}
        className="select-control w-full sm:w-56"
        disabled={busy || automaticPending || view.status === "loading"}
        id="active-branch"
        onChange={(event) => void changeContext(event.target.value)}
        value={currentFilialId}
      >
        <option value="">
          {view.status === "loading"
            ? "Carregando filiais…"
            : "Todas as filiais"}
        </option>
        {view.status === "ready" &&
          view.filiais.map((filial) => (
            <option key={filial.id} value={filial.id}>
              {filial.nome}
            </option>
          ))}
      </select>
      {message && (
        <p
          className="w-full break-words rounded-control bg-surface px-1 pt-0.5 text-xs text-danger sm:w-56 sm:truncate"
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
