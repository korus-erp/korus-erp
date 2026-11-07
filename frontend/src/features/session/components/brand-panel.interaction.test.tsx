import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { BrandPanel } from "./brand-panel";

vi.mock("next/image", () => ({
  default: ({ alt }: { alt: string }) => <span>{alt}</span>,
}));

function motionPreference(matches: boolean) {
  vi.stubGlobal("matchMedia", () => ({
    matches,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

function activeQuote() {
  return document.querySelector(".auth-quote-stage blockquote:not([aria-hidden])")?.textContent;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("renderiza 36 curvas determinísticas com fases e ciclos próximos de sete segundos", () => {
  motionPreference(false);
  const { container } = render(<BrandPanel />);
  const paths = container.querySelectorAll<SVGPathElement>(".auth-path");

  expect(paths).toHaveLength(36);
  expect(paths[0].getAttribute("pathLength")).toBe("1");
  expect(paths[0].style.animationDuration).toBe("6.8s");
  expect(paths[1].style.animationDelay).not.toBe(paths[0].style.animationDelay);
  expect(paths[0].getAttribute("d")).not.toBe(paths[1].getAttribute("d"));
});

test("mantém a primeira frase por 15 segundos e percorre as cinco em ciclo", () => {
  motionPreference(false);
  vi.useFakeTimers();
  render(<BrandPanel />);

  expect(activeQuote()).toContain("Warren Buffett");
  act(() => vi.advanceTimersByTime(14_999));
  expect(activeQuote()).toContain("Warren Buffett");

  for (const author of ["Jeff Bezos", "Mark Cuban", "Sara Blakely", "Bill Gates", "Warren Buffett"]) {
    act(() => vi.advanceTimersByTime(1));
    expect(activeQuote()).toContain(author);
    act(() => vi.advanceTimersByTime(14_999));
  }
});

test("reinicia o prazo de 15 segundos ao navegar manualmente", () => {
  motionPreference(false);
  vi.useFakeTimers();
  render(<BrandPanel />);

  act(() => vi.advanceTimersByTime(10_000));
  act(() => screen.getByRole("button", { name: "Mostrar citação de Sara Blakely" }).click());
  expect(activeQuote()).toContain("Sara Blakely");
  act(() => vi.advanceTimersByTime(14_999));
  expect(activeQuote()).toContain("Sara Blakely");
  act(() => vi.advanceTimersByTime(1));
  expect(activeQuote()).toContain("Bill Gates");
});

test("reinicia o prazo mesmo ao selecionar a frase atual e limpa o timer ao desmontar", () => {
  motionPreference(false);
  vi.useFakeTimers();
  const view = render(<BrandPanel />);

  act(() => vi.advanceTimersByTime(10_000));
  act(() => screen.getByRole("button", { name: "Mostrar citação de Warren Buffett" }).click());
  act(() => vi.advanceTimersByTime(14_999));
  expect(activeQuote()).toContain("Warren Buffett");
  act(() => vi.advanceTimersByTime(1));
  expect(activeQuote()).toContain("Jeff Bezos");

  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

test("pausa com a aba oculta e respeita movimento reduzido", () => {
  motionPreference(false);
  vi.useFakeTimers();
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  render(<BrandPanel />);

  visibility.mockReturnValue("hidden");
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  act(() => vi.advanceTimersByTime(30_000));
  expect(activeQuote()).toContain("Warren Buffett");

  visibility.mockReturnValue("visible");
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  act(() => vi.advanceTimersByTime(15_000));
  expect(activeQuote()).toContain("Jeff Bezos");
});

test("não avança automaticamente com movimento reduzido", () => {
  motionPreference(true);
  vi.useFakeTimers();
  render(<BrandPanel />);

  act(() => vi.advanceTimersByTime(45_000));
  expect(activeQuote()).toContain("Warren Buffett");
  act(() => screen.getByRole("button", { name: "Mostrar citação de Jeff Bezos" }).click());
  expect(activeQuote()).toContain("Jeff Bezos");
});
