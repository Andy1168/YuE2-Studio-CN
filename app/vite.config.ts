import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'fs';

const appVersion: string = JSON.parse(readFileSync(path.resolve(import.meta.dirname, '../desktop/src-tauri/tauri.conf.json'), 'utf8')).version;

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  // `scripts/run-webui.mjs` sets this when the studio service could not take its
  // default port, so the page still talks to the service this session started
  // instead of to whatever else holds 8791.
  const studio = process.env.YUE_STUDIO_PROXY || 'http://127.0.0.1:8791';
  return {
    server: {
      port: 3791,
      host: '0.0.0.0',
      proxy: {
        '/v1': {
          target: studio,
          changeOrigin: true,
        },
        '/setup': {
          target: studio,
          changeOrigin: true,
        },
        '/engine': {
          target: studio,
          changeOrigin: true,
        },
        '/health': {
          target: studio,
          changeOrigin: true,
        },
        '/mcp': {
          target: studio,
          changeOrigin: true,
        },
        // There is deliberately no proxy for the retired ACE Node service:
        // the studio talks to the native Rust server only, so a stray legacy
        // request fails loudly in development instead of silently 500-ing.
      },
    },
    build: {
      // Tailwind's palette is oklch(); WebView2 before 111 (the last one for
      // Windows 7 and 8.1 is 109) drops those colours and every surface turns
      // transparent. Lightning CSS writes a plain colour first for it.
      cssTarget: 'chrome100',
      cssMinify: 'lightningcss',
      rollupOptions: {
        // the visualiser's own window is a second page
        input: {
          main: path.resolve(import.meta.dirname, 'index.html'),
          visualizer: path.resolve(import.meta.dirname, 'visualizer.html'),
        },
      },
    },
    optimizeDeps: {
      exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'],
    },
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
    },
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      }
    }
  };
});
