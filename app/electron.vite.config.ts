import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import type { Plugin } from 'vite';

const shared = { '@shared': resolve(__dirname, 'src/shared') };

/**
 * Content-Security-Policy del renderer.
 *
 * En producción es estricta: solo recursos propios y ninguna conexión de red. En desarrollo
 * hay que permitir el preámbulo inline de React Refresh, los <style> que inyecta Vite y el
 * WebSocket de HMR contra el servidor local.
 */
const CSP = {
  build: [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'none'",
  ],
  serve: [
    "default-src 'none'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self' ws://localhost:*",
  ],
};

function contentSecurityPolicy(): Plugin {
  let mode: keyof typeof CSP = 'build';
  return {
    name: 'forja:csp',
    configResolved(config) {
      mode = config.command;
    },
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP[mode].join('; ') },
        injectTo: 'head-prepend',
      },
    ],
  };
}

export default defineConfig({
  main: { resolve: { alias: shared } },
  preload: { resolve: { alias: shared } },
  renderer: {
    resolve: { alias: shared },
    plugins: [contentSecurityPolicy(), react()],
  },
});
