import { defineConfig } from 'vitest/config';
import basicSsl from '@vitejs/plugin-basic-ssl';

export default defineConfig({
  root: 'src',
  plugins: [basicSsl()],
  server: {
    port: 5173,
    open: true,
    host: true
  },
  build: {
    outDir: '../dist',
    sourcemap: false,
    minify: 'terser'
  },
  test: {
    environment: 'node'
  }
});
