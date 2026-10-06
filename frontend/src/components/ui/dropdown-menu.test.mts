import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readDropdownMenuSource = () =>
  readFile(new URL("./dropdown-menu.tsx", import.meta.url), "utf8");

test("expõe a API pública do DropdownMenu sobre as primitives do Radix", async () => {
  const source = await readDropdownMenuSource();
  const exports = [
    "DropdownMenu",
    "DropdownMenuTrigger",
    "DropdownMenuContent",
    "DropdownMenuItem",
    "DropdownMenuCheckboxItem",
    "DropdownMenuRadioItem",
    "DropdownMenuLabel",
    "DropdownMenuSeparator",
    "DropdownMenuShortcut",
    "DropdownMenuGroup",
    "DropdownMenuSub",
    "DropdownMenuSubContent",
    "DropdownMenuSubTrigger",
    "DropdownMenuRadioGroup",
  ];

  for (const component of exports) {
    assert.match(source, new RegExp(`export const ${component}\\b`));
  }

  assert.match(source, /DropdownMenuPrimitive\.Root/);
  assert.match(source, /DropdownMenuPrimitive\.Trigger/);
  assert.match(source, /DropdownMenuPrimitive\.ItemIndicator/);
  assert.equal(
    source.match(/<DropdownMenuPrimitive\.Portal>/g)?.length,
    2,
  );
  assert.doesNotMatch(source, /export const DropdownMenuPortal\b/);
  assert.match(source, /collisionPadding = 8/);
  assert.match(source, /sideOffset = 4/);
});

test("adapta o DropdownMenu aos tokens Korus sem código shadcn", async () => {
  const source = await readDropdownMenuSource();

  assert.match(source, /bg-surface/);
  assert.match(source, /text-ink/);
  assert.match(source, /bg-subtle/);
  assert.match(source, /border-line/);
  assert.match(source, /bg-line/);
  assert.doesNotMatch(
    source,
    /bg-popover|text-popover-foreground|bg-accent|text-accent-foreground|bg-muted|border-input|green-|#42D674|#80EF80|#BADBA2|#E3F0A3|class-variance-authority|@radix-ui\/react-slot/i,
  );
});

test("aplica cursor interativo e preserva o cursor de itens desabilitados", async () => {
  const source = await readDropdownMenuSource();

  assert.match(
    source,
    /const itemInteractionClasses =\s*\n\s*"cursor-pointer data-\[disabled\]:cursor-not-allowed"/,
  );
  assert.equal(source.match(/itemInteractionClasses/g)?.length, 5);
  assert.doesNotMatch(source, /cursor-default/);
});
