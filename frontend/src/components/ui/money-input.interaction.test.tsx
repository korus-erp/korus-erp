import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, expect, test } from "vitest";
import { MoneyInput } from "./money-input";

function Controlled() {
  const [value, setValue] = useState("");
  return <><label htmlFor="money">Valor</label><MoneyInput id="money" value={value} onChange={setValue} /><output data-testid="value">{value}</output></>;
}
afterEach(cleanup);
test("formata digitação e colagem em reais", async () => {
  const user = userEvent.setup();
  render(<Controlled />);
  const input = screen.getByRole("textbox", { name: "Valor" }) as HTMLInputElement;
  await user.type(input, "125050");
  expect(input.value).toBe("R$ 1.250,50");
  await user.clear(input);
  await user.paste("R$ 10.000,00");
  expect(input.value).toBe("R$ 10.000,00");
});
