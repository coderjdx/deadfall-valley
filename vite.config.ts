import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

function stampServiceWorker(): Plugin {
  return {
    name: 'stamp-service-worker',
    closeBundle() {
      const swPath = resolve(__dirname, 'dist/sw.js');
      if (!existsSync(swPath)) return;
      const version = Date.now().toString(36);
      const src = readFileSync(swPath, 'utf8').replace(/__BUILD_VERSION__/g, version);
      writeFileSync(swPath, src, 'utf8');
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [stampServiceWorker()],
  server: {
    port: 5173,
    strictPort: false,
  },
});
