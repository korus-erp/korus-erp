import { dashboardIllustrativeFixture } from "../data/dashboard-fixture";
import type { DashboardService } from "./dashboard-service";

export const mockDashboardService: DashboardService = {
  async getIllustrativeData() {
    return dashboardIllustrativeFixture;
  },
};
