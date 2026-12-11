import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const SHARE_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'";
/** Origins the page may contact for the WebDAV mirror (F07). Empty unless the person building the app lists them (VITE_DAV_ORIGINS=https://cloud.example.org,...). Only plain origins are accepted. */
const DAV = (process.env.VITE_DAV_ORIGINS ?? '').split(',').map((s) => s.trim()).filter((s) => { try { const u = new URL(s); return (u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))) && u.origin === s.replace(/\/$/, ''); } catch { return false; } }).map((s) => s.replace(/\/$/, ''));
const CSP = [
  "default-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  `connect-src 'self'${DAV.length ? ' ' + DAV.join(' ') : ''}`,
  "frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com https://www.loom.com https://www.google.com/maps/embed",
  "manifest-src 'self'",
  "worker-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

/** Emits sw.js with the list of built files to precache, and adds a CSP in production builds only. */
function pwa(): Plugin {
  return {
    name: 'marginalia-pwa',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html) => html.replace('<!--CSP-->', `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`).replace('<!--SHARE_CSP-->', `<meta http-equiv="Content-Security-Policy" content="${SHARE_CSP}" />`),
    },
    generateBundle(_opts, bundle) {
      // Fonts: every browser that can run this app takes woff2, so the woff and ttf fallbacks KaTeX ships are not cached.
      const files = Object.keys(bundle).filter((f) => !f.endsWith('.map') && !/\.(woff|ttf)$/.test(f));
      const extra = ['./', 'offline.html', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
      const list = [...new Set([...files, ...extra])];
      const version = createHash('sha256').update(list.join('|') + files.map((f) => {
        const b = bundle[f];
        return b.type === 'chunk' ? b.code.length : String((b as { source: string | Uint8Array }).source.length);
      }).join(',')).digest('hex').slice(0, 10);
      const tpl = readFileSync('src/sw.template.js', 'utf8')
        .replace('__VERSION__', version)
        .replace('__PRECACHE__', JSON.stringify(list));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: tpl });
    },
  };
}

export default defineConfig({
  plugins: [react(), pwa()],
  build: { target: 'es2022', sourcemap: false, rollupOptions: { input: { main: 'index.html', share: 'share.html', pluginHost: 'plugin-host.html' } } },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
