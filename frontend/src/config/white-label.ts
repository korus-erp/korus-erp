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
