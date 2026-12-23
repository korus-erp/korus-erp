"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { korusBrand, type BrandConfig } from "@/config/brand";
import { useMetadadosMarca } from "../hooks/use-metadados-marca";
import type { metadadosMarcaEmpresa } from "../model/publicacao";

const MarcaEmpresa = createContext<{
  marca: BrandConfig;
  empresaId: string | null;
  onBrandFailure?: () => void;
}>({ marca: korusBrand, empresaId: null });

export function MarcaEmpresaProvider({ marca, empresaId = null, metadados, children }: {
  marca: BrandConfig;
  empresaId?: string | null;
  metadados?: ReturnType<typeof metadadosMarcaEmpresa>;
  children: ReactNode;
}) {
  const [marcaComFalha, setMarcaComFalha] = useState<BrandConfig>();
  const falhou = marca === marcaComFalha;
  const onBrandFailure = useCallback(() => setMarcaComFalha(marca), [marca]);
  const favicon = useMetadadosMarca(falhou, onBrandFailure, metadados);
  return <MarcaEmpresa.Provider value={{
    marca: falhou ? korusBrand : marca,
    empresaId,
    onBrandFailure,
  }}>
    {metadados && <link rel="icon" href={favicon.href} type={favicon.type} />}
    {children}
  </MarcaEmpresa.Provider>;
}

export function useMarcaEmpresa() {
  return useContext(MarcaEmpresa);
}
