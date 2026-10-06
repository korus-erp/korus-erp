import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readDialogSource = () =>
  readFile(new URL("./dialog.tsx", import.meta.url), "utf8");

test("expõe a composição oficial do Dialog sobre as primitives do Radix", async () => {
  const source = await readDialogSource();
  const exports = [
    "Dialog",
    "DialogTrigger",
    "DialogOverlay",
    "DialogContent",
    "DialogClose",
    "DialogHeader",
    "DialogTitle",
    "DialogDescription",
    "DialogBody",
    "DialogFooter",
  ];

  for (const component of exports) {
    assert.match(source, new RegExp(`export const ${component}\\b`));
  }

  assert.match(source, /DialogPrimitive\.Root/);
  assert.match(source, /DialogPrimitive\.Trigger/);
  assert.match(source, /<DialogPrimitive\.Portal>/);
  assert.doesNotMatch(source, /export const DialogPortal\b/);
  assert.match(source, /DialogPrimitive\.Close/);
  assert.match(source, /DialogPrimitive\.Title/);
  assert.match(source, /DialogPrimitive\.Description/);
  assert.match(source, />Fechar<\/span>/);
});

test("mantém o Dialog livre dos elementos descartados da referência externa", async () => {
  const source = await readDialogSource();

  assert.doesNotMatch(
    source,
    /Workspace|example\.com|radial-gradient|green-|#42D674|#80EF80|#BADBA2|#E3F0A3/i,
  );
});
