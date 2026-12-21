import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The source tree (migrated from Create React App) keeps JSX inside `.js` files,
// so esbuild must treat every file under src/ as JSX.
const jsxInJs = /src\/.*\.jsx?$/;

export default defineConfig({
  plugins: [
    react({
      include: /\.(jsx|js)$/,
    }),
  ],
  esbuild: {
    loader: 'jsx',
    include: jsxInJs,
    exclude: [],
  },
  optimizeDeps: {
    esbuildOptions: {
      loader: { '.js': 'jsx' },
    },
  },
  base: './',
  publicDir: 'public',
  server: {
    port: 3000,
    strictPort: true,
  },
  preview: {
    port: 3000,
    strictPort: true,
  },
  build: {
    outDir: 'build',
    emptyOutDir: true,
    sourcemap: false,
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/setupTests.js',
    css: true,
  },
});
