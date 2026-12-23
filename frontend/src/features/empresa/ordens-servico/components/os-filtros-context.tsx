"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { gerarUuid } from "@/lib/uuid";

type Filtros = { busca: string; cpf: string };
type FiltroSalvo = Filtros & { usuarioId: string };
const OsFiltrosContext = createContext<{
  consultar: (id: string | null, usuarioId: string) => Filtros | undefined;
  salvar: (usuarioId: string, filtros: Filtros) => string;
} | null>(null);

export function OsFiltrosProvider({ children }: { children: ReactNode }) {
  const [filtrosSalvos, setFiltrosSalvos] = useState(new Map<string, FiltroSalvo>());
  return <OsFiltrosContext.Provider value={{
    consultar(id, usuarioId) {
      const filtros = id ? filtrosSalvos.get(id) : undefined;
      return filtros?.usuarioId === usuarioId ? filtros : undefined;
    },
    salvar(usuarioId, filtros) {
      const id = gerarUuid();
      setFiltrosSalvos(anteriores => new Map(anteriores).set(id, { ...filtros, usuarioId }));
      return id;
    },
  }}>{children}</OsFiltrosContext.Provider>;
}

export function useOsFiltros() {
  const context = useContext(OsFiltrosContext);
  if (!context) throw new Error("Contexto de filtros de OS indisponível.");
  return context;
}
