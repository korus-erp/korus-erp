import { korusBrand, type BrandConfig } from "./brand";
import type { CSSProperties } from "react";

export interface TemaWhiteLabel {
  nome: string;
  primaria: string;
  secundaria: string;
  cabecalho: "PADRAO" | "SECUNDARIA";
  cantos: "PADRAO" | "RETOS";
}

export interface TokensWhiteLabel {
  primariaForte: string;
  textoPrimario: string;
  fundoCabecalho: string;
  textoCabecalho: string;
}

export function estiloDaPrevia(tema: TemaWhiteLabel, tokens: TokensWhiteLabel, contrasteValido: boolean) {
  const corControlePadrao = "#0F172A";
  const estilo = {
    "--wl-primaria": contrasteValido ? tema.primaria : corControlePadrao,
    "--wl-primaria-forte": contrasteValido ? tokens.primariaForte : corControlePadrao,
    "--wl-texto-primario": contrasteValido ? tokens.textoPrimario : "#FFFFFF",
    "--wl-cabecalho": tokens.fundoCabecalho,
    "--wl-texto-cabecalho": tokens.textoCabecalho,
    "--wl-foco-cabecalho": contrasteValido ? tokens.primariaForte : tokens.textoCabecalho,
    "--wl-raio-card": tema.cantos === "RETOS" ? "0" : "var(--radius-card)",
    "--wl-raio-controle": tema.cantos === "RETOS" ? "0" : "var(--radius-control)",
  };
  return estilo as CSSProperties & typeof estilo;
}

export interface TemaPublicado {
  versao: number;
  tema: TemaWhiteLabel;
  tokens: TokensWhiteLabel;
  temLogo: boolean;
  temFavicon: boolean;
}

const cor = (valor: unknown): valor is string => typeof valor === "string" && /^#[0-9a-f]{6}$/i.test(valor);
const objeto = (valor: unknown): valor is Record<string, unknown> =>
  typeof valor === "object" && valor !== null && !Array.isArray(valor);

export function versaoPublicada(valor: string | null) {
  return valor !== null && /^[1-9]\d{0,9}$/.test(valor) && Number(valor) <= 2147483647;
}

export function lerTemaPublicado(valor: unknown): TemaPublicado | null {
  if (!objeto(valor)) return null;
  const { versao, tema, tokens, temLogo, temFavicon } = valor;
  if (typeof versao !== "number" || !versaoPublicada(String(versao)) || !objeto(tema) || !objeto(tokens)) return null;
  const { nome, primaria, secundaria, cabecalho, cantos } = tema;
  const { primariaForte, textoPrimario, fundoCabecalho, textoCabecalho } = tokens;
  if (typeof nome !== "string" || !nome.trim() || nome.length > 80 || /[\p{Cc}]/u.test(nome) ||
      !cor(primaria) || !cor(secundaria) || !cor(primariaForte) || !cor(textoPrimario) ||
      !cor(fundoCabecalho) || !cor(textoCabecalho) ||
      (cabecalho !== "PADRAO" && cabecalho !== "SECUNDARIA") || (cantos !== "PADRAO" && cantos !== "RETOS")) return null;
  return {
    versao, tema: { nome, primaria, secundaria, cabecalho, cantos },
    tokens: { primariaForte, textoPrimario, fundoCabecalho, textoCabecalho },
    temLogo: temLogo === true, temFavicon: temFavicon === true,
  };
}

export function urlMidiaPublicada(empresa: string, tipo: "logo" | "favicon", versao: number) {
  return `/api/empresa/white-label/publicado/${tipo}?${new URLSearchParams({ empresa, versao: String(versao) })}`;
}

export function marcaPublicada(publicacao: TemaPublicado | null | undefined, logoUrl?: string): BrandConfig {
  if (!publicacao) return korusBrand;
  const { tema, tokens } = publicacao;
  return {
    ...korusBrand,
    name: tema.nome,
    shortName: Array.from(tema.nome)[0].toLocaleUpperCase("pt-BR"),
    logoUrl: logoUrl ?? korusBrand.logoUrl,
    logoWideUrl: logoUrl ?? korusBrand.logoWideUrl,
    colors: {
      ...korusBrand.colors,
      primary: tema.primaria, primaryStrong: tokens.primariaForte, primaryForeground: tokens.textoPrimario,
      secondary: tema.secundaria,
      ...(tema.cabecalho === "SECUNDARIA" && { header: tokens.fundoCabecalho, headerForeground: tokens.textoCabecalho }),
    },
    radius: tema.cantos === "RETOS" ? { card: "0", control: "0" } : korusBrand.radius,
  };
}

export function marcaParaEmpresa(empresa: string, publicacao: TemaPublicado | null) {
  return marcaPublicada(publicacao, publicacao?.temLogo ? urlMidiaPublicada(empresa, "logo", publicacao.versao) : undefined);
}
