"use client";

import { useEffect, useState } from "react";
import { korusBrand } from "@/config/brand";
import { metadadosMarcaEmpresa } from "../model/publicacao";
import { consultarFaviconPublicado } from "../services/publicacao-cliente";

const padrao = metadadosMarcaEmpresa(korusBrand);

export function useMetadadosMarca(falhou: boolean, rejeitarMarca: () => void, metadados?: ReturnType<typeof metadadosMarcaEmpresa>) {
  const favicon = metadados?.favicon;
  const [icone, setIcone] = useState<{ origem: string; href: string; rejeitarMarca: () => void }>();
  useEffect(() => {
    if (falhou || !favicon || favicon === padrao.favicon) return;
    const controller = new AbortController();
    let href: string | undefined;

    void consultarFaviconPublicado(favicon, controller.signal).then((imagem) => {
      if (controller.signal.aborted) return;
      if (!imagem) {
        rejeitarMarca();
        return;
      }
      href = URL.createObjectURL(imagem);
      setIcone({ origem: favicon, href, rejeitarMarca });
    }).catch(() => { if (!controller.signal.aborted) rejeitarMarca(); });

    return () => {
      controller.abort();
      if (href) URL.revokeObjectURL(href);
    };
  }, [falhou, favicon, rejeitarMarca]);

  useEffect(() => {
    if (!falhou || !metadados) return;
    const titulo = document.querySelector("title");
    if (titulo?.textContent !== metadados.title) return;
    titulo.textContent = padrao.title;

    return () => {
      if (titulo.textContent === padrao.title) titulo.textContent = metadados.title;
    };
  }, [falhou, metadados]);

  if (!falhou && icone && icone.origem === favicon && icone.rejeitarMarca === rejeitarMarca) {
    return { href: icone.href, type: "image/png" };
  }
  return { href: padrao.favicon, type: "image/svg+xml" };
}
