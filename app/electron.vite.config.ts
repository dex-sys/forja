import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import type { Plugin } from 'vite';
import {
  buildTokensCss,
  contrastReport,
  type DesignTokens,
} from './src/shared/design-tokens';
import { cspForMeta, type CspMode } from './src/shared/csp';

const shared = { '@shared': resolve(__dirname, 'src/shared') };

/** The app's version for the renderer: an exported trace says what made it (S3-19). */
const { version } = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')) as {
  readonly version: string;
};

/** Content-Security-Policy of the renderer as a <meta> tag (src/shared/csp.ts). */
function contentSecurityPolicy(): Plugin {
  let mode: CspMode = 'build';
  return {
    name: 'forja:csp',
    configResolved(config) {
      mode = config.command;
    },
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: cspForMeta(mode) },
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

/**
 * Lists the npm packages that end up in this bundle in `build/bundled/<target>.json`, as paths
 * relative to app/ (S1-12): scripts/third-party-notices.mjs gathers their licences, so the
 * notices cover what ships, nothing more and nothing less. Outside out/: not shipped itself.
 */
function bundledPackages(target: 'main' | 'preload' | 'renderer'): Plugin {
  return {
    name: 'forja:bundled-packages',
    generateBundle() {
      const packages = new Set<string>();
      for (const id of this.getModuleIds()) {
        const file = id.replace(/^\0/, '').split('?')[0] ?? '';
        const at = file.lastIndexOf(`${sep}node_modules${sep}`);
        if (at < 0) continue;
        const [scope, name] = file.slice(at + 14).split(sep);
        if (!scope) continue;
        const dir = scope.startsWith('@') && name ? `${scope}${sep}${name}` : scope;
        packages.add(relative(__dirname, file.slice(0, at + 14) + dir).split(sep).join('/'));
      }
      const out = resolve(__dirname, 'build', 'bundled');
      mkdirSync(out, { recursive: true });
      writeFileSync(resolve(out, `${target}.json`), `${JSON.stringify([...packages].sort(), null, 2)}\n`);
    },
  };
}

export default defineConfig({
  main: {
    resolve: { alias: shared },
    // Everything the main needs is bundled (vscode-jsonrpc): the package ships no node_modules.
    build: { externalizeDeps: false },
    plugins: [bundledPackages('main')],
  },
  preload: { resolve: { alias: shared }, plugins: [bundledPackages('preload')] },
  renderer: {
    resolve: { alias: shared },
    define: { __FORJA_VERSION__: JSON.stringify(version) },
    plugins: [contentSecurityPolicy(), designTokens(), react(), bundledPackages('renderer')],
  },
});
