import type { DashboardDataSource } from "./dashboard-service";
import { MockDashboardDataSource } from "./mock-dashboard-service";

// Composition root: replace only this binding when the Node.js API is ready.
export const dashboardDataSource: DashboardDataSource =
  new MockDashboardDataSource();
