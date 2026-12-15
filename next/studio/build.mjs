import {build} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));
await build({
  configFile: false,
  root,
  base: './',
  plugins: [react()],
  publicDir: resolve(root, '../public'),
  build: {
    outDir: resolve(root, '../artifacts/motion-studio'),
    emptyOutDir: true,
    rollupOptions: {input: {
      studio: resolve(root, 'index.html'),
      stage: resolve(root, 'stage.html'),
      notifications: resolve(root, 'notifications/index.html'),
      workspace: resolve(root, 'workspace/index.html'),
      live: resolve(root, 'live/index.html')
    }}
  }
});
