import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {splitVendorChunkPlugin} from 'vite';
import fs from 'fs';

const readDefinitionHash = () =>
  String(
    JSON.parse(fs.readFileSync('public/definitions/hash.json', 'utf8')),
  );
const base = process.env.VITE_BASE_PATH || '/';

const definitionHashPlugin = () => ({
  name: 'hw75-definition-hash',
  transformIndexHtml(html: string) {
    return html.replace('__HW75_DEFINITION_HASH__', readDefinitionHash());
  },
});

// https://vitejs.dev/config/
export default defineConfig({
  base,
  plugins: [react(), definitionHashPlugin(), splitVendorChunkPlugin()],
  assetsInclude: ['**/*.glb'],
  envDir: '.',
  server: {open: true},
  resolve: {
    alias: {
      src: path.resolve(__dirname, './src'),
      assets: path.resolve(__dirname, './src/assets'),
    },
  },
  optimizeDeps: {
    include: ['@the-via/reader'],
    esbuildOptions: {
      // Node.js global to browser globalThis
      define: {
        global: 'globalThis',
      },
      // Enable esbuild polyfill plugins
      plugins: [],
    },
  },
});
