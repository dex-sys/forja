import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import type { Plugin } from 'vite';
import {
  buildTokensCss,
  contrastReport,
  type DesignTokens,
} from './src/shared/design-tokens';

const shared = { '@shared': resolve(__dirname, 'src/shared') };

/**
 * Content-Security-Policy of the renderer.
 *
 * Strict in builds: own resources only and no network connections at all. Development has to
 * allow the inline React Refresh preamble, the <style> elements Vite injects and the HMR
 * WebSocket to the local dev server.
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

/**
 * Design tokens from their single source, docs/design-system/tokens.json:
 * `virtual:forja/tokens.css` (the CSS variables) and `virtual:forja/tokens` (the JSON, for the
 * specimen page). The build fails if any declared WCAG contrast pair falls below its minimum.
 */
function designTokens(): Plugin {
  const source = resolve(__dirname, '../docs/design-system/tokens.json');
  const ids: Record<string, string> = {
    'virtual:forja/tokens.css': '\0forja-tokens.css',
    'virtual:forja/tokens': '\0forja-tokens',
  };
  return {
    name: 'forja:tokens',
    resolveId: (id) => ids[id],
    load(id) {
      if (!Object.values(ids).includes(id)) return null;
      this.addWatchFile(source);
      const tokens = JSON.parse(readFileSync(source, 'utf8')) as DesignTokens;
      const failing = contrastReport(tokens).filter((r) => !r.ok);
      if (failing.length > 0) {
        const list = failing.map((r) => `${r.fg} on ${r.bg}: ${r.ratio.toFixed(2)}:1 < ${r.min}`);
        this.error(`Design tokens fail WCAG contrast:\n${list.join('\n')}`);
      }
      return id.endsWith('.css')
        ? buildTokensCss(tokens)
        : `export default ${JSON.stringify(tokens)};`;
    },
  };
}

export default defineConfig({
  main: { resolve: { alias: shared } },
  preload: { resolve: { alias: shared } },
  renderer: {
    resolve: { alias: shared },
    plugins: [contentSecurityPolicy(), designTokens(), react()],
  },
});
