import { readSessionToken, SESSION_COOKIE } from "../../../session/services/session-cookie.ts";
import { resolveBackendBaseUrl } from "../../../session/services/session-service.ts";
import { readBoundedAdminBody } from "../../administradores/services/administradores-relay.ts";
import { isSmtpConfiguration, projectSmtpConfiguration } from "../model/smtp-configuration.ts";

export async function relaySmtp(request: Request, backendUrl: string | undefined, backendRequest: typeof fetch = fetch) {
  const fail = (status: number) => Response.json({ code: "SMTP_CONFIGURATION_UNAVAILABLE" },
    { status, headers: { "Cache-Control": "no-store" } });
  if (!["GET", "POST"].includes(request.method)) return fail(405);
  const url = new URL(request.url);
  if (url.search) return fail(400);
  if (request.method === "POST" && request.headers.get("origin") !== url.origin) return fail(403);
  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return fail(401);
  const base = resolveBackendBaseUrl(backendUrl);
  if (!base) return fail(503);
  let body: unknown;
  if (request.method === "POST") {
    if (request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") return fail(400);
    body = await readBoundedAdminBody(request, 5_000);
    if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some((key) => !["SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM", "versao"].includes(key))) return fail(400);
  }
  try {
    const response = await backendRequest(new URL("/super-admin/configuracao-smtp", base), {
      method: request.method, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8_000),
      headers: { Cookie: `${SESSION_COOKIE}=${token}`,
        ...(request.method === "POST" ? { Origin: request.headers.get("origin")!, "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (response.status !== 200) return fail([400, 401, 403, 409].includes(response.status) ? response.status : 503);
    const data: unknown = await response.json();
    if (!isSmtpConfiguration(data)) return fail(503);
    return Response.json(projectSmtpConfiguration(data), { headers: { "Cache-Control": "no-store" } });
  } catch { return fail(503); }
}
