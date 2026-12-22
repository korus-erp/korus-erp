"use client";

import { useState } from "react";
import { korusBrand, type BrandConfig } from "@/config/brand";

export function BrandLogo({ brand, compact = false, className, onReady }: {
  brand: BrandConfig;
  compact?: boolean;
  className?: string;
  onReady?: () => void;
}) {
  const url = compact ? brand.logoUrl : brand.logoWideUrl ?? brand.logoUrl;
  const fallback = compact ? korusBrand.logoUrl : korusBrand.logoWideUrl;
  const [falhas, setFalhas] = useState<readonly string[]>([]);
  const src = [url, fallback].find((opcao) => opcao && !falhas.includes(opcao));
  if (!src) return <span className={className}>{compact ? korusBrand.shortName : korusBrand.name}</span>;
  // eslint-disable-next-line @next/next/no-img-element -- Protected and blob URLs must load directly in the browser.
  return <img key={src} src={src} alt={src === fallback ? korusBrand.name : brand.name}
    width={compact ? 32 : 300} height={compact ? 32 : 100} decoding="async" className={className}
    onLoad={onReady} onError={() => {
      setFalhas((anteriores) => [...anteriores, src]);
      if (!fallback || src === fallback) onReady?.();
    }} />;
}
