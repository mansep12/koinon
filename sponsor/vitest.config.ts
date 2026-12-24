import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // node:sqlite still announces itself as experimental on Node 22 and 24.
    poolOptions: { forks: { execArgv: ['--disable-warning=ExperimentalWarning'] } },
  },
});
