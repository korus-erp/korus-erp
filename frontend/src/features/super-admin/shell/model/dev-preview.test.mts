import assert from "node:assert/strict";
import test from "node:test";
import { assertDevelopmentPreview } from "./dev-preview.ts";

test("disponibiliza o preview somente em development", () => {
  let unavailableCalls = 0;
  const unavailable = (): never => {
    unavailableCalls++;
    throw new Error("404");
  };

  assert.doesNotThrow(() => assertDevelopmentPreview("development", unavailable));
  assert.equal(unavailableCalls, 0);

  for (const environment of ["production", "test", undefined]) {
    assert.throws(
      () => assertDevelopmentPreview(environment, unavailable),
      /404/,
    );
  }
  assert.equal(unavailableCalls, 3);
});
