import type { DashboardDataSource } from "./dashboard-data-source";
import { MockDashboardDataSource } from "./mock-dashboard-data-source";

// Composition root: replace only this binding when the Node.js API is ready.
export const dashboardDataSource: DashboardDataSource =
  new MockDashboardDataSource();
