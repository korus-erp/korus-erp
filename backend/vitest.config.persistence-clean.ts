import { defineConfig, mergeConfig } from 'vitest/config';
import persistenceConfig from './vitest.config.persistence.js';

process.env.TEST_REQUIRE_EMPTY_DATABASE = 'true';

export default mergeConfig(
  persistenceConfig,
  defineConfig({
    test: {
      name: 'persistência em banco limpo',
    },
  }),
);
