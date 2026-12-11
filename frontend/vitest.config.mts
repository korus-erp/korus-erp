import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true },
  test: {
    environment: "jsdom",
    include: [
      "src/features/empresa/caixas/**/*.interaction.test.tsx",
      "src/features/empresa/caixas/model/*.test.ts",
      "src/features/empresa/usuarios/**/*.test.ts",
      "src/features/empresa/usuarios/**/*.interaction.test.tsx",
      "src/features/empresa/shell/components/*.interaction.test.tsx",
      "src/features/empresa/produtos/components/*.interaction.test.tsx",
      "src/features/empresa/categorias/components/*.interaction.test.tsx",
      "src/features/empresa/dashboard/components/*.interaction.test.tsx",
      "src/features/super-admin/empresas/components/*.interaction.test.tsx",
      "src/features/super-admin/administradores/components/*.interaction.test.tsx",
      "src/features/super-admin/dashboard/components/*.interaction.test.tsx",
      "src/features/super-admin/email/**/*.interaction.test.tsx",
      "src/components/ui/*.interaction.test.tsx",
      "src/features/empresa/locais/**/*.interaction.test.tsx",
      "src/features/empresa/locais/**/*.test.ts",
      "src/features/empresa/estoque/**/*.interaction.test.tsx",
      "src/features/empresa/estoque/**/*.test.ts",
      "src/features/empresa/ordens-servico/**/*.test.ts",
      "src/features/empresa/ordens-servico/**/*.interaction.test.tsx",
      "src/features/publico/proposta/**/*.test.ts",
      "src/features/publico/proposta/**/*.interaction.test.tsx",
      "src/lib/moeda.test.ts",
      "src/lib/uuid.test.ts",
      "src/features/landing/**/*.interaction.test.tsx",
      "src/features/session/components/*.interaction.test.tsx",
    ],
    testTimeout: 15000,
  },
});
