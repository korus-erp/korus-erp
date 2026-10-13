import assert from "node:assert/strict";
import test from "node:test";
import { createLatestRequest } from "./latest-request.ts";

test("resposta antiga não substitui consulta mais recente", async () => {
  const latest = createLatestRequest();
  let resolveOld!: (value: string) => void;
  let resolveNew!: (value: string) => void;
  const old = new Promise<string>((resolve) => { resolveOld = resolve; });
  const fresh = new Promise<string>((resolve) => { resolveNew = resolve; });
  let shown = "";
  const oldCurrent = latest.begin();
  const oldTask = old.then((value) => { if (oldCurrent()) shown = value; });
  const newCurrent = latest.begin();
  const newTask = fresh.then((value) => { if (newCurrent()) shown = value; });
  resolveNew("nova");
  await newTask;
  resolveOld("antiga");
  await oldTask;
  assert.equal(shown, "nova");
  latest.invalidate();
  assert.equal(newCurrent(), false);
});
