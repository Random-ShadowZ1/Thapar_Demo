import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico'],
      manifest: {
        name: 'SyncBridge Offline Health Records',
        short_name: 'SyncBridge',
        description: 'Offline-First Sync for Last-Mile Health and Education',
        theme_color: '#059669',
        background_color: '#f8fafc',
        display: 'standalone',
        start_url: '/',
        icons: [
          {
            src: '/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
        ],
      },
      workbox: {
        // Cache application shell and essential static resources
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        navigateFallback: '/index.html',
        // CRITICAL RULE (Task 10):
        // Do not indiscriminately cache authenticated patient API responses.
        // Patient records and observations are read exclusively from IndexedDB.
        navigateFallbackDenylist: [/^\/api\//, /^\/health/, /^\/ready/],
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
      '/health': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
      '/ready': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
    },
  },
});
