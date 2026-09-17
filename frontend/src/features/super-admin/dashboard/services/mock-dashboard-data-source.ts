import { dashboardDemoData } from "../data/dashboard-fixtures";
import type { DashboardData } from "../model/dashboard.types";
import type { DashboardDataSource } from "./dashboard-data-source";

const MOCK_LATENCY_MS = 250;

export class MockDashboardDataSource implements DashboardDataSource {
  async getDashboardData(): Promise<DashboardData> {
    await new Promise((resolve) => setTimeout(resolve, MOCK_LATENCY_MS));
    return structuredClone(dashboardDemoData);
  }
}
