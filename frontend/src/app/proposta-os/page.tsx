import type { Metadata } from "next";
import { PropostaScreen } from "@/features/publico/proposta/components/proposta-screen";

export const metadata: Metadata = { title: "Orçamento de serviço | Korus", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default function PropostaOsPage() { return <PropostaScreen />; }
