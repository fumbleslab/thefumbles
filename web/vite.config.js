import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  server: { port: 5299, proxy: { '/api': 'http://127.0.0.1:8799' } },
  build: {
    rollupOptions: {
      input: {
        home: resolve(import.meta.dirname, 'index.html'),
        app: resolve(import.meta.dirname, 'app/index.html'),
        docs: resolve(import.meta.dirname, 'docs/index.html'),
        nf: resolve(import.meta.dirname, '404.html'),
      },
    },
  },
});
