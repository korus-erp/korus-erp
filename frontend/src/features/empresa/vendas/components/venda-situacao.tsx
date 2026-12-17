import { Badge } from "@/components/ui/badge";
import { estadoVenda } from "../model/historico";

const cores: Record<string, string> = {
  CONCLUIDA: "bg-[#dcfce7] text-[#166534]",
  DEVOLVIDA_INTEGRAL: "bg-[#e9e9f9] text-[#4f46a5]",
  DEVOLVIDA_PARCIAL: "bg-[#fef3c7] text-[#92400e]",
  CANCELADA: "bg-[#fee2e2] text-[#991b1b]",
};

export function VendaSituacao({ estado }: { estado: string }) {
  return <Badge className={cores[estado] ?? "bg-[#eff0f2] text-[#51515a]"}>{estadoVenda(estado)}</Badge>;
}
