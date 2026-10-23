import type { DashboardCounts } from "../model/dashboard-data";

export interface DashboardService {
  getData(): Promise<DashboardCounts | null>;
}
