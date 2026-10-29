import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, expect, test } from "vitest";
import { SectionTabs } from "./section-tabs";
afterEach(cleanup);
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
