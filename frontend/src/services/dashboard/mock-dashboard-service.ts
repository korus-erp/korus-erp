import { dashboardDemoData } from "@/data/mock/dashboard-fixtures";
import type { DashboardData } from "@/domain/dashboard";
import type { DashboardDataSource } from "./dashboard-service";

const MOCK_LATENCY_MS = 250;

export class MockDashboardDataSource implements DashboardDataSource {
  async getDashboardData(): Promise<DashboardData> {
    await new Promise((resolve) => setTimeout(resolve, MOCK_LATENCY_MS));
    return structuredClone(dashboardDemoData);
  }
}
