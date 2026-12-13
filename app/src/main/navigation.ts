/** `true` if `url` is the app itself (same document, ignoring the fragment). */
export function isAppUrl(url: string, appUrl: string): boolean {
  try {
    const a = new URL(url);
    const b = new URL(appUrl);
    if (a.protocol !== b.protocol) return false;
    // Careful: file:, javascript: and data: URLs all have the opaque origin "null".
    if (a.protocol === 'file:') return a.pathname === b.pathname;
    if (a.protocol === 'http:' || a.protocol === 'https:') return a.origin === b.origin;
    return false;
  } catch {
    return false;
  }
}
