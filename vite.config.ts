import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const {
    API_PROXY_TARGET = 'http://127.0.0.1:8000',
    FRONTEND_HOST = 'localhost',
    FRONTEND_PORT = '3000',
  } = loadEnv(mode, process.cwd(), ['API_PROXY_TARGET', 'FRONTEND_HOST', 'FRONTEND_PORT']);
  const proxy = { '/api': API_PROXY_TARGET };
  return {
    build: {
      rollupOptions: {
        output: {
          manualChunks: { leaflet: ['leaflet'], auth: ['firebase/auth'], react: ['react', 'react-dom'] },
        },
      },
    },
    plugins: [react(), tailwindcss()],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    preview: { proxy },
    server: {
      host: FRONTEND_HOST,
      port: Number(FRONTEND_PORT),
      strictPort: true,
      proxy,
      fs: {
        deny: [
          '.env',
          '.env.*',
          '**/.venv/**',
          '**/backend/**',
          '**/.local-db/**',
          '**/.git/**',
          '**/*.local',
          '**/*.{crt,pem,dump}',
        ],
      },
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: { ignored: ['**/.local-db/**', '**/.venv/**', '**/backend/**', '**/*.local'] },
    },
  };
});
