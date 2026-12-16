import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`.
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    setupFiles: ['./test/login-test-environment.ts'],
    root: './',
    include: ['**/*.spec.ts'],
    exclude: [
      'test/empresas.persistence.e2e-spec.ts',
      'test/identidades.persistence.e2e-spec.ts',
      'test/tenant-transactions.persistence.e2e-spec.ts',
    ],
  },
});
