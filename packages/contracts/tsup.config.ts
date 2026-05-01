import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/products.ts', 'src/events.ts', 'src/sanitize.ts'],
  format: ['cjs', 'esm'],
  dts: true,
  clean: false,
  sourcemap: false,
  splitting: false,
});
