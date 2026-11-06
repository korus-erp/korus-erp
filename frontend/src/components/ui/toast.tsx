"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

export type ToastType = "success" | "error" | "info" | "warning";
export type ToastMessage = { type: ToastType; title: string; message?: string };
type Notice = ToastMessage & { id: number; remaining: number; duration: number; started: number | null; hovered: boolean; focused: boolean };
const tones = {
  success: { label: "Sucesso", text: "text-success", soft: "bg-success-soft", bar: "bg-success" },
  error: { label: "Erro", text: "text-danger", soft: "bg-danger-soft", bar: "bg-danger" },
  info: { label: "Informação", text: "text-ink", soft: "bg-primary-soft", bar: "bg-ink" },
  warning: { label: "Alerta", text: "text-warning", soft: "bg-warning-soft", bar: "bg-warning" },
};
type ToastApi = (message: ToastMessage) => void;
const ToastContext = createContext<ToastApi>(() => {});
const HostContext = createContext<(node: HTMLElement) => () => void>(() => () => {});
export const useToast = () => useContext(ToastContext);

/** Keeps the viewport inside the active modal's native focus scope. */
export function ToastDialogHost() {
  const register = useContext(HostContext);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current ? register(ref.current) : undefined, [register]);
  return <div ref={ref} />;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [notices, setNotices] = useState<Notice[]>([]);
  const [hosts, setHosts] = useState<HTMLElement[]>([]);
  const nextId = useRef(0);
  const notify = useCallback<ToastApi>((message) => {
    const id = ++nextId.current;
    const now = Date.now();
    const duration = message.type === "error" || message.type === "warning" ? 8000 : 5000;
    setNotices((items) => items.some(n => n.type === message.type && n.title === message.title && n.message === message.message)
      ? items : [...items, { ...message, id, duration, remaining: duration, started: items.length < 3 ? now : null, hovered: false, focused: false }]);
  }, []);
  const register = useCallback((node: HTMLElement) => {
    const resume = () => {
      const now = Date.now();
      setNotices(items => items.map((n, index) => ({ ...n,
        remaining: n.started === null || n.hovered || n.focused ? n.remaining : Math.max(0, n.remaining - (now - n.started)),
        hovered: false, focused: false, started: index < 3 ? now : null,
      })));
    };
    resume();
    setHosts(items => [...items, node]);
    return () => { resume(); setHosts(items => items.filter(item => item !== node)); };
  }, []);

  useEffect(() => {
    if (!notices.length) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setNotices(items => items.map((n, index) => {
        if (index >= 3 || n.hovered || n.focused) return n;
        return { ...n, remaining: n.started === null ? n.remaining : Math.max(0, n.remaining - (now - n.started)), started: now };
      }).filter(n => n.remaining > 0).map((n, index) => index < 3 && n.started === null ? { ...n, started: now } : n));
    }, 25);
    return () => window.clearInterval(timer);
  }, [notices.length]);

  const pause = useCallback((id: number, field: "hovered" | "focused", value: boolean) => {
    const now = Date.now();
    setNotices(items => items.map(n => n.id !== id ? n : {
      ...n, [field]: value,
      remaining: n.started === null || n.hovered || n.focused ? n.remaining : Math.max(0, n.remaining - (now - n.started)),
      started: now,
    }));
  }, []);
  const dismiss = useCallback((id: number) => {
    const now = Date.now();
    setNotices(items => items.filter(n => n.id !== id).map((n, index) =>
      index < 3 && n.started === null ? { ...n, started: now } : n));
  }, []);
  const viewport = <section aria-label="Notificações" aria-live="polite" aria-relevant="additions" className="pointer-events-none fixed right-4 top-4 z-[70] flex w-[calc(100%-2rem)] flex-col gap-3 sm:w-[420px]">
    {notices.slice(0, 3).map(notice => {
      const tone = tones[notice.type];
      return <div key={notice.id} role="status" aria-atomic="true" onMouseEnter={() => pause(notice.id, "hovered", true)} onMouseLeave={() => pause(notice.id, "hovered", false)} onFocusCapture={() => pause(notice.id, "focused", true)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) pause(notice.id, "focused", false); }} className="pointer-events-auto relative flex items-start gap-3 rounded-card border border-line bg-surface p-4 text-ink shadow-toast">
        <span aria-hidden="true" className={cn("flex size-9 shrink-0 items-center justify-center rounded-control", tone.soft, tone.text)}><span className={cn("toast-symbol", tone.bar)} style={{ maskImage: `url(/assets/toast/${notice.type}.svg)` }} /></span>
        <div className="min-w-0 flex-1 space-y-1 break-words leading-5">
          <p className={cn("text-[11px] font-semibold", tone.text)}>{tone.label}</p>
          <p className="max-w-[174px] text-sm font-semibold sm:max-w-[248px]">{notice.title}</p>
          {notice.message && <p className="max-w-[174px] text-[13px] text-muted sm:max-w-[248px]">{notice.message}</p>}
        </div>
        <button type="button" aria-label={`Fechar aviso: ${notice.title}`} onClick={() => dismiss(notice.id)} className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-control text-muted hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-strong sm:size-8"><span aria-hidden="true" className="toast-close-symbol bg-muted" /></button>
        <div aria-hidden="true" className={cn("absolute bottom-1 left-4 right-4 h-1 overflow-hidden rounded-full", tone.soft)}><div className={cn("h-full origin-left rounded-full", tone.bar)} style={{ width: `${notice.remaining / notice.duration * 100}%` }} /></div>
      </div>;
    })}
  </section>;
  return <ToastContext.Provider value={notify}><HostContext.Provider value={register}><div className="contents" onInvalidCapture={() => notify({ type: "warning", title: "Revise os dados", message: "Confira os campos destacados antes de continuar." })}>{children}</div>{hosts.length ? createPortal(viewport, hosts[hosts.length - 1]) : viewport}</HostContext.Provider></ToastContext.Provider>;
}
