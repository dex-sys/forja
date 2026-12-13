import { readFile } from 'node:fs/promises';
import { protocol, type Session } from 'electron';
import { APP_SCHEME, appHeaders, contentType, resolveAppFile } from './app-files';

/**
 * The built renderer is served from forja://app/ instead of file:// (Electron security
 * checklist): a proper origin, nothing outside the build reachable, and real response headers,
 * so the CSP travels as a header. Must be called before the app is ready.
 */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: APP_SCHEME, privileges: { standard: true, secure: true } },
  ]);
}

/** Serves the files under `root` (the renderer build) on the app scheme of `session`. */
export function serveApp(session: Session, root: string): void {
  session.protocol.handle(APP_SCHEME, async (request) => {
    if (request.method !== 'GET') return new Response(null, { status: 405 });
    const file = resolveAppFile(request.url, root);
    const type = file && contentType(file);
    if (!file || !type) return new Response(null, { status: 404 });
    try {
      return new Response(await readFile(file), { headers: appHeaders(type) });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}
