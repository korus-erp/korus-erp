import { empresasFixture } from "../data/empresas-fixture";
import type { EmpresasService } from "./empresas-service";

export const mockEmpresasService: EmpresasService = {
  async list() {
    return {
      status: "success",
      data: empresasFixture,
    };
  },
};
