import type { DashboardData } from "../model/dashboard.types";

export interface DashboardDataSource {
  getDashboardData(): Promise<DashboardData>;
}
