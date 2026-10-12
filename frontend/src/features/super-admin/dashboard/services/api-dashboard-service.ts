import { isSessionToken, SESSION_COOKIE } from "../../../session/services/session-cookie.ts";
import { resolveBackendBaseUrl } from "../../../session/services/session-service.ts";
import type { DashboardCounts } from "../model/dashboard-data.ts";

function validCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function isDashboardCounts(value: unknown): value is DashboardCounts {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  return validCount(data.empresasCadastradas)
    && validCount(data.empresasAtivas)
    && validCount(data.empresasBloqueadas)
    && validCount(data.usuariosHabilitados)
    && validCount(data.filiaisAtivas)
    && (data.convitesPendentes === null || validCount(data.convitesPendentes));
}

export async function fetchDashboard(
  token: string | undefined,
  backendUrl: string | undefined,
  request: typeof fetch = fetch,
): Promise<DashboardCounts | null> {
  if (!isSessionToken(token)) return null;
  const base = resolveBackendBaseUrl(backendUrl);
  if (!base) return null;
  try {
    const response = await request(new URL("/super-admin/dashboard", base), {
      method: "GET",
      headers: { Cookie: `${SESSION_COOKIE}=${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return null;
    const data: unknown = await response.json();
    return isDashboardCounts(data) ? data : null;
  } catch {
    return null;
  }
}
