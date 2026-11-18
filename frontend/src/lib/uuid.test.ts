import { afterEach, expect, test, vi } from "vitest";
import { gerarUuid } from "./uuid";

afterEach(() => vi.unstubAllGlobals());

test("usa randomUUID nativo quando disponível", () => {
  const uuid = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  vi.stubGlobal("crypto", { randomUUID: () => uuid });
  expect(gerarUuid()).toBe(uuid);
});

test.each([
  { byte: 0, esperado: "00000000-0000-4000-8000-000000000000" },
  { byte: 255, esperado: "ffffffff-ffff-4fff-bfff-ffffffffffff" },
])("gera UUID v4 usando bytes aleatórios $byte sem randomUUID", ({ byte, esperado }) => {
  vi.stubGlobal("crypto", { getRandomValues: (bytes: Uint8Array) => bytes.fill(byte) });
  expect(gerarUuid()).toBe(esperado);
});
