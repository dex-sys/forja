// Content-Security-Policy of the renderer: one source for the <meta> tag the build writes
// (electron.vite.config.ts) and the HTTP header the app protocol sends (main/app-protocol.ts).

/** Production: own resources only; no inline code, network, frames, forms or <base>. */
const BUILD = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
];

/**
 * Development also needs the inline React Refresh preamble, the <style> elements Vite injects
 * and the HMR WebSocket to the local dev server.
 */
const SERVE = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self' ws://localhost:*",
  "base-uri 'none'",
  "form-action 'none'",
];

/** Directives a <meta> policy ignores (with a console warning): they go in the header only. */
const HEADER_ONLY = ["frame-ancestors 'none'"];

export type CspMode = 'build' | 'serve';

/** The policy for the <meta> tag of index.html. */
export function cspForMeta(mode: CspMode): string {
  return (mode === 'build' ? BUILD : SERVE).join('; ');
}

/** The policy for the Content-Security-Policy header of the built app. */
export function cspForHeader(): string {
  return [...BUILD, ...HEADER_ONLY].join('; ');
}
