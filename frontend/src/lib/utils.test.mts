import assert from "node:assert/strict";
import test from "node:test";
import { cn } from "./utils.ts";

test("combina classes condicionais e resolve conflitos do Tailwind", () => {
  assert.equal(
    cn("px-2 text-muted", false && "hidden", ["px-4", { "text-ink": true }]),
    "px-4 text-ink",
  );
});
