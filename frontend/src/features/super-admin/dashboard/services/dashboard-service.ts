import type { DashboardIllustrativeData } from "../model/dashboard-data";

export interface DashboardService {
  getIllustrativeData(): Promise<DashboardIllustrativeData>;
}
