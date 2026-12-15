import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const apiPort = process.env.MEMENTO_API_PORT ?? '4500';

/**
 * D-212, after the build: the compressed copies the API serves, and the list of files the service worker stores
 * (code, styles, latin fonts; the other alphabets are stored if they are ever used).
 */
function fastStart(): Plugin {
  return {
    name: 'memento-fast-start',
    apply: 'build',
    closeBundle() {
      const dist = resolve(import.meta.dirname, 'dist');
      const files = readdirSync(join(dist, 'assets')).filter((f) => !/\.(br|gz)$/.test(f));
      const stored = files.filter((f) => /\.(js|css)$|-latin-\d+-normal-.*\.woff2$/.test(f)).sort();
      const sw = join(dist, 'sw.js');
      writeFileSync(
        sw,
        readFileSync(sw, 'utf8').replace(
          '/* ASSETS */',
          stored.map((f) => JSON.stringify(`/assets/${f}`)).join(','),
        ),
      );
      for (const f of files.filter((x) => /\.(js|css)$/.test(x))) {
        const path = join(dist, 'assets', f);
        const data = readFileSync(path);
        writeFileSync(`${path}.br`, brotliCompressSync(data));
        writeFileSync(`${path}.gz`, gzipSync(data, { level: 9 }));
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), fastStart()],
  server: {
    host: process.env.MEMENTO_HOST ?? '127.0.0.1',
    port: Number(process.env.MEMENTO_WEB_DEV_PORT ?? 4501),
    strictPort: true,
    proxy: { '/api': `http://127.0.0.1:${apiPort}` },
  },
  build: { outDir: 'dist', sourcemap: false },
});
