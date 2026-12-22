"use client";

import { createContext, useContext, type CSSProperties, type ReactNode } from "react";

const BrandStyleContext = createContext<CSSProperties | undefined>(undefined);

export function BrandStyleScope({ style, children }: { style: CSSProperties; children: ReactNode }) {
  return <BrandStyleContext.Provider value={style}>{children}</BrandStyleContext.Provider>;
}

export function useBrandStyle(style?: CSSProperties) {
  const inherited = useContext(BrandStyleContext);
  return inherited && style ? { ...inherited, ...style } : style ?? inherited;
}
