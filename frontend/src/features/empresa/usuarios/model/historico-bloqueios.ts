import { isUuid } from "../../model/identifiers.ts";

export type EventoBloqueio = {
  id: string;
  acao: "BLOQUEAR_CONTA" | "DESBLOQUEAR_CONTA";
  motivo: string | null;
  responsavel: string;
  ocorridoEm: string;
};
export type HistoricoBloqueios = {
  empresaId: string;
  filialId: string;
  usuarioId: string;
  itens: EventoBloqueio[];
  total: number;
  pagina: number;
  limite: number;
};
export function isHistoricoBloqueios(
  value: unknown,
): value is HistoricoBloqueios {
  if (!value || typeof value !== "object") return false;
  const page = value as Partial<HistoricoBloqueios>;
  return (
    typeof page.empresaId === "string" &&
    isUuid(page.empresaId) &&
    typeof page.filialId === "string" &&
    isUuid(page.filialId) &&
    typeof page.usuarioId === "string" &&
    isUuid(page.usuarioId) &&
    Number.isSafeInteger(page.total) &&
    Number(page.total) >= 0 &&
    Number.isSafeInteger(page.pagina) &&
    Number(page.pagina) >= 1 &&
    Number(page.pagina) <= 100000 &&
    Number.isSafeInteger(page.limite) &&
    Number(page.limite) >= 1 &&
    Number(page.limite) <= 100 &&
    Array.isArray(page.itens) &&
    page.itens.length <= Number(page.limite) &&
    page.itens.length <= Number(page.total) &&
    page.itens.every((item: unknown) => {
      if (!item || typeof item !== "object") return false;
      const event = item as Partial<EventoBloqueio>;
      return (
        typeof event.id === "string" &&
        isUuid(event.id) &&
        (event.acao === "BLOQUEAR_CONTA" ||
          event.acao === "DESBLOQUEAR_CONTA") &&
        (event.motivo === null || typeof event.motivo === "string") &&
        typeof event.responsavel === "string" &&
        !!event.responsavel.trim() &&
        typeof event.ocorridoEm === "string" &&
        /^\d{4}-\d{2}-\d{2}T/.test(event.ocorridoEm) &&
        Number.isFinite(Date.parse(event.ocorridoEm))
      );
    })
  );
}
export function historicoPublico(page: HistoricoBloqueios): HistoricoBloqueios {
  return {
    empresaId: page.empresaId,
    filialId: page.filialId,
    usuarioId: page.usuarioId,
    total: page.total,
    pagina: page.pagina,
    limite: page.limite,
    itens: page.itens.map(({ id, acao, motivo, responsavel, ocorridoEm }) => ({
      id,
      acao,
      motivo,
      responsavel,
      ocorridoEm,
    })),
  };
}
