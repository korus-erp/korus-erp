import type { Metadata } from "next";
import { WhiteLabelScreen } from "@/features/super-admin/empresas/components/white-label-screen";

export const metadata: Metadata = { title: "Identidade visual | Korus Super Admin" };

export default async function WhiteLabelPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <WhiteLabelScreen key={id} empresaId={id} />;
}
