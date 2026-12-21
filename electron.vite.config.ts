import { defineConfig } from 'electron-vite';
import { resolve } from 'node:path';

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        output: { chunkFileNames: '[name]-[hash].js' },
        input: { index: resolve(__dirname, 'src/main/entry.ts'), mcp: resolve(__dirname, 'src/main/mcp/stdio.ts') }
      }
    }
  },
  preload: {
    build: {
      rollupOptions: {
        input: resolve(__dirname, 'src/preload/index.ts')
      }
    }
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    esbuild: {
      jsx: 'automatic'
    }
  }
});
