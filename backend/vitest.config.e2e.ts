import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    setupFiles: ['./test/login-test-environment.ts'],
    root: './',
    include: ['**/*.e2e-spec.ts'],
    exclude: ['test/*.persistence.e2e-spec.ts'],
  },
});
