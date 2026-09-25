import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    root: './',
    include: [
      'test/empresas.persistence.e2e-spec.ts',
      'test/tenant-transactions.persistence.e2e-spec.ts',
    ],
    fileParallelism: false,
    globalSetup: ['./test/persistence.global-setup.ts'],
  },
});
