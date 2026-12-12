import { defineConfig } from 'vite';
import { resolve } from 'node:path';
/** Builds the PDF page the phone app shows in its PDF viewer. Run through scripts/build-editor.mjs. */
export default defineConfig({
  build: { outDir: 'dist-pdf', emptyOutDir: true, target: 'es2022', assetsInlineLimit: 100_000_000, cssCodeSplit: false, modulePreload: false, sourcemap: false, rollupOptions: { input: resolve('pdf-embed.html'), output: { inlineDynamicImports: true } } },
});
