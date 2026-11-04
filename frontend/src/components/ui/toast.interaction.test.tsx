import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToastProvider, useToast, type ToastType } from "./toast";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "./dialog";

afterEach(() => { cleanup(); vi.useRealTimers(); });
function Actions() {
  const notify = useToast();
  return <>{(["success", "error", "info", "warning"] as ToastType[]).map(type => <button key={type} onClick={() => notify({ type, title: type })}>{type}</button>)}<button onClick={() => notify({ type: "success", title: "Quinto" })}>Quinto</button></>;
}
const advance = (time: number) => act(() => vi.advanceTimersByTime(time));

describe("Toast", () => {
  it("mostra os quatro tipos, mantém a fila e conta o tempo somente ao exibir", () => {
    vi.useFakeTimers(); render(<ToastProvider><Actions /></ToastProvider>);
    for (const type of ["success", "error", "info", "warning"]) fireEvent.click(screen.getByRole("button", { name: type }));
    expect(screen.getAllByRole("status")).toHaveLength(3);
    expect(screen.queryByText("Alerta")).toBeNull();
    advance(5000);
    expect(screen.getAllByRole("status")).toHaveLength(2);
    expect(screen.getByText("Erro")).toBeTruthy(); expect(screen.getByText("Alerta")).toBeTruthy();
    advance(3000); expect(screen.queryByText("Erro")).toBeNull();
    advance(4975); expect(screen.getByText("Alerta")).toBeTruthy();
    advance(25); expect(screen.queryByRole("status")).toBeNull();
  });
  it("agrupa mensagens idênticas sem reiniciar e preserva resultados distintos", () => {
    vi.useFakeTimers(); render(<ToastProvider><Actions /></ToastProvider>);
    fireEvent.click(screen.getByRole("button", { name: "success" })); advance(3000);
    fireEvent.click(screen.getByRole("button", { name: "success" }));
    fireEvent.click(screen.getByRole("button", { name: "Quinto" }));
    expect(screen.getAllByRole("status")).toHaveLength(2);
    advance(2000); expect(screen.queryByRole("button", { name: "Fechar aviso: success" })).toBeNull();
    expect(screen.getByRole("button", { name: "Fechar aviso: Quinto" })).toBeTruthy();
  });
  it("inicia o tempo do próximo aviso no instante do fechamento manual", () => {
    vi.useFakeTimers(); render(<ToastProvider><Actions /></ToastProvider>);
    for (const type of ["success", "error", "info", "warning"]) fireEvent.click(screen.getByRole("button", { name: type }));
    advance(1000);
    fireEvent.click(screen.getByRole("button", { name: "Fechar aviso: success" }));
    expect(screen.getByText("Alerta")).toBeTruthy();
    advance(7975); expect(screen.getByText("Alerta")).toBeTruthy();
    advance(25); expect(screen.queryByRole("status")).toBeNull();
  });
  it("pausa por mouse e foco em conjunto e retoma pelo tempo restante", () => {
    vi.useFakeTimers(); render(<ToastProvider><Actions /></ToastProvider>);
    fireEvent.click(screen.getByRole("button", { name: "success" })); advance(2000);
    const notice = screen.getByRole("status"), close = screen.getByRole("button", { name: "Fechar aviso: success" });
    fireEvent.mouseEnter(notice); fireEvent.focus(close); advance(9000);
    fireEvent.mouseLeave(notice); advance(9000); expect(screen.getByRole("status")).toBeTruthy();
    fireEvent.blur(close); advance(2975); expect(screen.getByRole("status")).toBeTruthy();
    advance(25); expect(screen.queryByRole("status")).toBeNull();
  });
  it("não rouba foco e permite fechar pelo teclado com diálogo modal aberto", async () => {
    const user = userEvent.setup();
    render(<ToastProvider><Dialog><DialogTrigger>Abrir</DialogTrigger><DialogContent><DialogTitle>Cadastro</DialogTitle><DialogDescription>Revise os dados.</DialogDescription><Actions /></DialogContent></Dialog></ToastProvider>);
    await user.click(screen.getByRole("button", { name: "Abrir" }));
    const action = screen.getByRole("button", { name: "success" }); await user.click(action);
    expect(document.activeElement).toBe(action);
    const close = screen.getByRole("button", { name: "Fechar aviso: success" });
    for (let i = 0; i < 8 && document.activeElement !== close; i++) await user.tab();
    expect(document.activeElement).toBe(close); await user.keyboard("{Enter}");
    expect(screen.queryByRole("status")).toBeNull(); expect(screen.getByRole("dialog")).toBeTruthy();
  });
  it("limpa os avisos ao desmontar a infraestrutura, como em um recarregamento", () => {
    const view = render(<ToastProvider><Actions /></ToastProvider>);
    fireEvent.click(screen.getByRole("button", { name: "success" })); view.unmount();
    render(<ToastProvider><Actions /></ToastProvider>); expect(screen.queryByRole("status")).toBeNull();
  });
  it("retoma o tempo restante ao fechar um modal que continha aviso focado", () => {
    vi.useFakeTimers();
    render(<ToastProvider><Dialog defaultOpen><DialogContent><DialogTitle>Cadastro</DialogTitle><DialogDescription>Revise os dados.</DialogDescription><Actions /></DialogContent></Dialog></ToastProvider>);
    fireEvent.click(screen.getByRole("button", { name: "success" })); advance(2000);
    const close = screen.getByRole("button", { name: "Fechar aviso: success" });
    fireEvent.focus(close); advance(1000);
    fireEvent.keyDown(close, { key: "Escape", code: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    advance(2975); expect(screen.getByRole("status")).toBeTruthy();
    advance(25); expect(screen.queryByRole("status")).toBeNull();
  });
});
