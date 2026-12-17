import type { ComandoPos } from "../model/pos-venda";

export const chavePosVendaPendente = (usuarioId: string, filialId: string, vendaId: string) => `korus:pos-venda:${usuarioId}:${filialId}:${vendaId}`;
export function lerPosVendaPendente(chave: string): ComandoPos | null {
  try {
    const salvo = sessionStorage.getItem(chave);
    if (!salvo) return null;
    const comando = JSON.parse(salvo) as ComandoPos;
    return typeof comando.path === "string" && comando.body && typeof comando.body.chaveIdempotencia === "string" ? comando : null;
  } catch { return null; }
}
