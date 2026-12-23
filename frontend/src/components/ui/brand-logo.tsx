"use client";

import { useRef, useState } from "react";
import { korusBrand, type BrandConfig } from "@/config/brand";

export function BrandLogo({ brand, compact = false, className, onReady, onBrandFailure }: {
  brand: BrandConfig;
  compact?: boolean;
  className?: string;
  onReady?: () => void;
  onBrandFailure?: () => void;
}) {
  const url = compact ? brand.logoUrl : brand.logoWideUrl ?? brand.logoUrl;
  const fallback = compact ? korusBrand.logoUrl : korusBrand.logoWideUrl;
  const [falhas, setFalhas] = useState<readonly string[]>([]);
  const imagemProcessada = useRef<HTMLImageElement | null>(null);
  const src = [url, fallback].find((opcao) => opcao && !falhas.includes(opcao));
  if (!src) return <span className={className}>{compact ? korusBrand.shortName : korusBrand.name}</span>;

  const concluir = (imagem: HTMLImageElement, carregou: boolean) => {
    if (imagemProcessada.current === imagem) return;
    imagemProcessada.current = imagem;
    if (carregou) {
      onReady?.();
      return;
    }
    setFalhas((anteriores) => [...anteriores, src]);
    if (src !== fallback) onBrandFailure?.();
    if (!fallback || src === fallback) onReady?.();
  };

  // eslint-disable-next-line @next/next/no-img-element -- Protected and blob URLs must load directly in the browser.
  return <img key={src} src={src} alt={src === fallback ? korusBrand.name : brand.name}
    width={compact ? 32 : 300} height={compact ? 32 : 100} decoding="async" className={className}
    ref={(imagem) => { if (imagem?.complete) concluir(imagem, imagem.naturalWidth > 0); }}
    onLoad={({ currentTarget }) => concluir(currentTarget, true)}
    onError={({ currentTarget }) => concluir(currentTarget, false)} />;
}
