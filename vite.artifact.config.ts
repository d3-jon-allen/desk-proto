import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Single-bundle build for the Claude artifact (inlined by scripts/inline-artifact.mjs).
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist-artifact',
    cssCodeSplit: false,
    modulePreload: false,
    rollupOptions: {
      input: { main: resolve(__dirname, 'index.html') },
      output: { inlineDynamicImports: true },
    },
  },
});
