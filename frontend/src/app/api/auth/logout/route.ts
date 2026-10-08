import { relayLogout } from "@/features/session/services/logout-relay";

export async function POST(request: Request): Promise<Response> {
  const backendUrl = process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
  return relayLogout(request, backendUrl);
}
