import { defineConfig } from 'vite';
import { resolve } from 'node:path';

/** Builds the editor page the phone app shows inside its editing view. App actions that need the phone (open a note, load a picture)
 *  are replaced by messages to the phone (src/editor-embed/actionsStub.ts). Run through scripts/build-editor.mjs. */
export default defineConfig({
  resolve: { alias: [{ find: /^(\.\.\/)+state\/actions$/, replacement: resolve('src/editor-embed/actionsStub.ts') }] },
  build: {
    outDir: 'dist-editor', emptyOutDir: true, target: 'es2019', assetsInlineLimit: 100_000_000, cssCodeSplit: false, modulePreload: false, sourcemap: false,
    rollupOptions: { input: resolve('editor-embed.html'), output: { inlineDynamicImports: true } },
  },
});
