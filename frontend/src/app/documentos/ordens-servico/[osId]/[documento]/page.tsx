import { MarcaEmpresaProvider } from "@/features/empresa/white-label/components/marca-empresa";
import { getMarcaEmpresa } from "@/features/empresa/white-label/services/publicacao-servidor";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OsDocumentoScreen } from "@/features/empresa/ordens-servico/components/os-documento-screen";
import { isDocumentoTipo } from "@/features/empresa/ordens-servico/model/documentos";
import { isUuid } from "@/features/empresa/model/identifiers";
import { RouteAccess } from "@/features/session/components/route-access";
import { getServerSession } from "@/features/session/services/server-session";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

export const metadata: Metadata = {
  title: "Documento da ordem de serviço | Korus",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function DocumentoPage({ params }: { params: Promise<{ osId: string; documento: string }> }) {
  const route = await params;
  if (!isUuid(route.osId) || !isDocumentoTipo(route.documento)) notFound();
  const session = await getServerSession();
  const identity = session.status === "authenticated" ? session.identity : null;
  const empresa = identity && identity.perfil !== "SUPER_ADMIN" ? identity : null;
  const { marca, empresaId } = await getMarcaEmpresa();
  return (
    <RouteAccess ambiente="empresa" capacidade="ORDENS_SERVICO">
      {empresa?.empresaId && (
        <MarcaEmpresaProvider marca={marca} empresaId={empresaId}><OsDocumentoScreen
          key={`${route.osId}:${route.documento}`}
          osId={route.osId}
          documento={route.documento}
          filialIdSessao={empresa.perfil === "OPERACIONAL" ? empresa.filialId : null}
          empresaNomeFantasia={empresa.empresaNomeFantasia ?? null}
          filiaisAtivas={empresa.filiaisAtivas ?? []}
        /></MarcaEmpresaProvider>
      )}
    </RouteAccess>
  );
}
