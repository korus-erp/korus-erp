import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, expect, test } from "vitest";
import { formatMask, maskRaw, MaskedInput, type MaskKind } from "./masked-input";

function Controlled({ kind }: { kind: MaskKind }) {
  const [value, setValue] = useState("");
  return <><label htmlFor="masked">Valor</label><MaskedInput id="masked" mask={kind} value={value} onChange={setValue} /><output data-testid="raw">{value}</output></>;
}

afterEach(cleanup);

test("formata CPF, CNPJ alfanumérico e telefone sem perder dados válidos", () => {
  expect(formatMask("12345678909", "cpf")).toBe("123.456.789-09");
  expect(maskRaw("12.ABC.345/01DE-35", "cnpj")).toBe("12ABC34501DE35");
  expect(formatMask("12ABC34501DE35", "cnpj")).toBe("12.ABC.345/01DE-35");
  expect(formatMask("1133334444", "phone")).toBe("(11) 3333-4444");
  expect(formatMask("11933334444", "phone")).toBe("(11) 93333-4444");
});

test("input controlado aceita colagem e preserva cursor ao editar no meio", async () => {
  const user = userEvent.setup();
  render(<Controlled kind="cpf" />);
  const input = screen.getByRole("textbox", { name: "Valor" }) as HTMLInputElement;
  await user.click(input);
  await user.paste("123.456.789-09");
  expect(input.value).toBe("123.456.789-09");
  expect(screen.getByTestId("raw").textContent).toBe("12345678909");
  input.setSelectionRange(5, 5);
  await user.keyboard("9");
  expect(input.selectionStart).toBeLessThan(input.value.length);
  expect(screen.getByTestId("raw").textContent?.length).toBe(11);
});

test("backspace sobre separador remove dígito adjacente sem perder a máscara", async () => {
  const user = userEvent.setup();
  render(<Controlled kind="cpf" />);
  const input = screen.getByRole("textbox", { name: "Valor" }) as HTMLInputElement;
  await user.type(input, "12345678909");
  input.focus();
  input.setSelectionRange(4, 4);
  await user.keyboard("{Backspace}");
  expect(screen.getByTestId("raw").textContent).toBe("1245678909");
  expect(input.value).toBe("124.567.890-9");
});

test("telefone muda para formato móvel ao receber o décimo primeiro dígito", async () => {
  const user = userEvent.setup();
  render(<Controlled kind="phone" />);
  const input = screen.getByRole("textbox", { name: "Valor" }) as HTMLInputElement;
  await user.type(input, "1133334444");
  expect(input.value).toBe("(11) 3333-4444");
  await user.type(input, "5");
  expect(input.value).toBe("(11) 33334-4445");
});
