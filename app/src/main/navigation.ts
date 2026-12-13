import { APP_HOST, APP_SCHEME } from './app-files';

/** `true` if `url` belongs to the app: the dev server, or forja://app/ in a build. */
export function isAppUrl(url: string, appUrl: string): boolean {
  try {
    const a = new URL(url);
    const b = new URL(appUrl);
    if (a.protocol !== b.protocol) return false;
    // Careful: custom schemes, file:, javascript: and data: URLs have the opaque origin "null"
    // in Node, so the app scheme compares hosts. file: is never the app (forja://app/ is).
    if (a.protocol === `${APP_SCHEME}:`) return a.host === b.host && a.host === APP_HOST;
    if (a.protocol === 'http:' || a.protocol === 'https:') return a.origin === b.origin;
    return false;
  } catch {
    return false;
  }
}
