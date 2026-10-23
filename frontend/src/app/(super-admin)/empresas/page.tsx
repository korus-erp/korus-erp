import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = {
  title: "Empresas | Korus Super Admin",
};

export default function EmpresasPage() {
  redirect("/admin/empresas");
}
