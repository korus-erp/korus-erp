import { render } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { korusBrand } from "@/config/brand";
import { BrandLogo } from "./brand-logo";

test("reconhece o logo que carregou antes da hidratação", () => {
  const pronto = vi.fn();
  const logo = <BrandLogo brand={korusBrand} onReady={pronto} />;
  const container = document.createElement("div");
  container.innerHTML = renderToString(logo);
  const imagem = container.querySelector("img")!;
  Object.defineProperties(imagem, {
    complete: { value: true },
    naturalWidth: { value: 100 },
  });
  const view = render(logo, { container, hydrate: true });
  expect(pronto).toHaveBeenCalledOnce();
  view.unmount();
});
