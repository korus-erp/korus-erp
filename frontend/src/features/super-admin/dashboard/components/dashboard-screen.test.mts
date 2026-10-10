import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("mostra erro e indisponibilidade sem usar fixture ilustrativa", async () => {
  const [screen, card] = await Promise.all([
    readFile(new URL("./dashboard-screen.tsx", import.meta.url), "utf8"),
    readFile(new URL("./dashboard-metric-card.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(screen, /Indicadores indisponíveis/);
  assert.match(screen, /role="alert"/);
  assert.match(card, /Indisponível/);
  assert.doesNotMatch(screen, /Dados ilustrativos|dashboardIllustrativeFixture/);
});
