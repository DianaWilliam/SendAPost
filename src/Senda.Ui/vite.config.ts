/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: '/',
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: '../Senda.Desktop/wwwroot',
    emptyOutDir: true,
    modulePreload: {
      resolveDependencies(_filename, deps) {
        return deps.filter((dep) => !dep.includes('mock-bridge'));
      },
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (normalized.includes('/src/ipc/types')) {
            return 'ipc-types';
          }
          if (normalized.includes('/src/ipc/mockBridge') || normalized.includes('/src/ipc/mock/')) {
            return 'mock-bridge';
          }
          if (!normalized.includes('node_modules')) {
            return undefined;
          }
          if (
            normalized.includes('@codemirror') ||
            normalized.includes('@lezer') ||
            normalized.includes('/codemirror/')
          ) {
            return 'vendor-codemirror';
          }
          if (normalized.includes('@tanstack')) {
            return 'vendor-table';
          }
          if (normalized.includes('lucide-react')) {
            return 'vendor-icons';
          }
          if (
            normalized.includes('/react/') ||
            normalized.includes('/react-dom/') ||
            normalized.includes('/scheduler/') ||
            normalized.includes('/zustand/')
          ) {
            return 'vendor-react';
          }
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
