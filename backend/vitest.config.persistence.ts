import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    setupFiles: ['./test/login-test-environment.ts'],
    root: './',
    fileParallelism: false,
    include: [
      'test/vendas.persistence.e2e-spec.ts',
      'test/login-bff.persistence.e2e-spec.mjs',
      'test/login-rate-limit.persistence.e2e-spec.ts',
      'test/caixa.persistence.e2e-spec.ts',
      'test/operacionais.persistence.e2e-spec.ts',
      'test/smtp-configuration.persistence.e2e-spec.ts',
      'test/catalogo-bff.persistence.e2e-spec.mjs',
      'test/estoque.persistence.e2e-spec.ts',
      'test/ordens-servico.persistence.e2e-spec.ts',
      'test/empresa-dashboard.persistence.e2e-spec.ts',
      'test/unidades-fisicas.persistence.e2e-spec.ts',
      'test/produtos.persistence.e2e-spec.ts',
      'test/categorias.persistence.e2e-spec.ts',
      'test/administradores.persistence.e2e-spec.ts',
      'test/super-admin-dashboard.persistence.e2e-spec.ts',
      'test/empresas-administrativas.persistence.e2e-spec.ts',
      'test/audit.persistence.e2e-spec.ts',
      'test/authorization.persistence.e2e-spec.ts',
      'test/auth.persistence.e2e-spec.ts',
      'test/bootstrap-super-admin.persistence.e2e-spec.ts',
      'test/empresas.persistence.e2e-spec.ts',
      'test/identidades.persistence.e2e-spec.ts',
      'test/rls.persistence.e2e-spec.ts',
      'test/tenant-transactions.persistence.e2e-spec.ts',
    ],
    globalSetup: ['./test/persistence.global-setup.ts'],
  },
});
