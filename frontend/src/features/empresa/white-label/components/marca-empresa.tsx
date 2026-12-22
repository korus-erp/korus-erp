"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { korusBrand, type BrandConfig } from "@/config/brand";
import { lerTemaPublicado, marcaParaEmpresa } from "@/config/white-label";

const MarcaEmpresa = createContext<{ marca: BrandConfig; empresaId: string | null } | null>(null);

export function MarcaEmpresaProvider({ marca, empresaId = null, children }: { marca: BrandConfig; empresaId?: string | null; children: ReactNode }) {
  return <MarcaEmpresa.Provider value={{ marca, empresaId }}>{children}</MarcaEmpresa.Provider>;
}

export function useMarcaEmpresa() {
  return useContext(MarcaEmpresa)?.marca ?? korusBrand;
}

export function useMarcaDocumento(modal: boolean) {
  const inicial = useContext(MarcaEmpresa);
  const empresaId = inicial?.empresaId;
  const consultar = modal && Boolean(empresaId);
  const [atual, setAtual] = useState<{ empresaId: string; marca: BrandConfig }>();
  useEffect(() => {
    if (!consultar || !empresaId) return;
    const controller = new AbortController();
    async function atualizar(empresaEsperada: string) {
      let marca = korusBrand;
      try {
        const response = await fetch("/api/empresa/white-label/publicado", {
          cache: "no-store", credentials: "same-origin", signal: controller.signal,
        });
        if (response.ok) {
          const resultado = await response.json();
          const tema = lerTemaPublicado(resultado?.publicacao);
          if (tema && resultado.empresa === empresaEsperada) {
            marca = marcaParaEmpresa(empresaEsperada, tema);
          }
        }
      } catch {
        // A marca padrão permite a impressão quando a consulta falha.
      }
      if (!controller.signal.aborted) setAtual({ empresaId: empresaEsperada, marca });
    }
    void atualizar(empresaId);
    return () => controller.abort();
  }, [consultar, empresaId]);
  const marcaAtual = atual?.empresaId === empresaId ? atual?.marca : undefined;
  return { marca: (consultar ? marcaAtual : inicial?.marca) ?? korusBrand, consultando: consultar && marcaAtual === undefined };
}
