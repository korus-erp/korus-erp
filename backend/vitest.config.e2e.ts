import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    exclude: [
      'test/empresas.persistence.e2e-spec.ts',
      'test/tenant-transactions.persistence.e2e-spec.ts',
    ],
  },
});
