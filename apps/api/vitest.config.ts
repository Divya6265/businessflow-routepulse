import swc from 'unplugin-swc';
import tsconfigPaths from 'vite-tsconfig-paths';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    swc.vite({
      module: { type: 'es6' },
    }),
    tsconfigPaths(),
  ],
  test: {
    environment: 'node',
    fileParallelism: false,
    include: ['src/**/*.spec.ts', 'src/**/*.test.ts'],
  },
});
