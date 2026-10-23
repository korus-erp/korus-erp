import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readTextareaSource = () =>
  readFile(new URL("./textarea.tsx", import.meta.url), "utf8");

test("mantém resize-none como regra invariável da Textarea", async () => {
  const source = await readTextareaSource();

  assert.match(
    source,
    /className=\{cn\([\s\S]*?className,\s*"resize-none",\s*\)\}/,
  );
  assert.doesNotMatch(
    source,
    /resize-y|resize-x|resize-auto|resize-both|resize-\[/,
  );
});
