import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { SectionPanel, SectionTabs } from "./section-tabs";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
test("abas oferecem teclado, foco, seleção e associação aos painéis", async () => {
  function Example() {
    const [active, setActive] = useState("a");
    return (
      <>
        <SectionTabs
          id="test"
          tabs={[
            { id: "a", label: "Cadastro" },
            { id: "b", label: "Histórico" },
          ]}
          active={active}
          onChange={setActive}
          label="Seções"
        />
        <section
          id="test-a-panel"
          role="tabpanel"
          aria-labelledby="test-a-tab"
          hidden={active !== "a"}
        >
          Cadastro
        </section>
        <section
          id="test-b-panel"
          role="tabpanel"
          aria-labelledby="test-b-tab"
          hidden={active !== "b"}
        >
          Histórico
        </section>
      </>
    );
  }
  const user = userEvent.setup();
  render(<Example />);
  await user.tab();
  await user.keyboard("{ArrowRight}");
  expect(document.activeElement).toBe(
    screen.getByRole("tab", { name: "Histórico" }),
  );
  expect(
    screen
      .getByRole("tab", { name: "Histórico" })
      .getAttribute("aria-selected"),
  ).toBe("true");
  expect(screen.getByRole("tabpanel").id).toBe("test-b-panel");
  await user.keyboard("{Home}");
  expect(document.activeElement).toBe(
    screen.getByRole("tab", { name: "Cadastro" }),
  );
});

test("seletor mobile apresenta a seção atual e troca painéis sem perder dados preenchidos", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  function Example() {
    const [active, setActive] = useState("cadastro");
    return <><SectionTabs id="mobile" tabs={[{ id: "cadastro", label: "Cadastro" }, { id: "historico", label: "Histórico" }]}
      active={active} onChange={setActive} label="Seções de estoque" />
      <SectionPanel id="mobile" section="cadastro" active={active}><label>Descrição<input /></label></SectionPanel>
      <SectionPanel id="mobile" section="historico" active={active}>Registros anteriores</SectionPanel>
    </>;
  }
  const user = userEvent.setup();
  render(<Example />);
  expect(screen.queryByRole("tablist")).toBeNull();
  const selector = screen.getByRole("combobox", { name: "Seções de estoque" });
  await user.type(screen.getByLabelText("Descrição"), "Rascunho preservado");
  await user.selectOptions(selector, "historico");
  expect(screen.getByRole("heading", { name: "Histórico" })).toBeTruthy();
  expect(screen.getByRole("region", { name: "Histórico" }).textContent).toContain("Registros anteriores");
  expect(selector.getAttribute("aria-controls")).toBe("mobile-historico-panel");
  await user.selectOptions(selector, "cadastro");
  expect(screen.getByLabelText("Descrição")).toHaveProperty("value", "Rascunho preservado");
});
