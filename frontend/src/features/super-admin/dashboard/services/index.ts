import "server-only";
import { cookies } from "next/headers";
import { fetchDashboard } from "./api-dashboard-service";
import type { DashboardService } from "./dashboard-service";
import { SESSION_COOKIE } from "@/features/session/services/session-cookie";

export const dashboardService: DashboardService = {
  async getData() {
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    const backendUrl = process.env.KORUS_BACKEND_URL ??
      (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
    return fetchDashboard(token, backendUrl);
  },
};
