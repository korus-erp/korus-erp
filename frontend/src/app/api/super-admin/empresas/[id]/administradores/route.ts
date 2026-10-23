import { relayAdministradores } from "@/features/super-admin/administradores/services/administradores-relay";

function backendUrl() {
  return process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return relayAdministradores(request, id, "GET", backendUrl());
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return relayAdministradores(request, id, "POST", backendUrl());
}
