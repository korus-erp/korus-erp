import type { TemaWhiteLabel, TokensWhiteLabel } from "@/config/white-label";

interface Rascunho {
  revisao: number;
  temLogo: boolean;
  temFavicon: boolean;
}

export interface ConfiguracaoWhiteLabel extends Rascunho {
  nomeEmpresa: string;
  habilitado: boolean;
  rascunho: TemaWhiteLabel;
  publicada: { versao: number; tema: TemaWhiteLabel; temLogo: boolean; temFavicon: boolean } | null;
}

export interface PreviaWhiteLabel extends Rascunho {
  tema: TemaWhiteLabel;
  tokens: TokensWhiteLabel;
  contrasteValido: boolean;
}

export const LIMITE_NOME_EXIBICAO = 80;

export function nomeExibicaoValido(nome: string): boolean {
  const tamanho = nome.trim().length;
  return tamanho > 0 && tamanho <= LIMITE_NOME_EXIBICAO && !/[\p{Cc}]/u.test(nome);
}
