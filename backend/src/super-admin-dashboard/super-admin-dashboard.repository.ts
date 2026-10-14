import type { GlobalAuthorizationContext } from '../authorization/authorization-context.js';

export type SuperAdminDashboardCounts = {
  empresasCadastradas: number;
  empresasAtivas: number;
  empresasBloqueadas: number;
  usuariosHabilitados: number;
  filiaisAtivas: number;
  convitesPendentes: number;
};

export abstract class SuperAdminDashboardRepository {
  abstract consultar(
    context: GlobalAuthorizationContext,
  ): Promise<SuperAdminDashboardCounts>;
}
