/** `true` si `url` es la propia app (mismo documento, sin contar el fragmento). */
export function isAppUrl(url: string, appUrl: string): boolean {
  try {
    const a = new URL(url);
    const b = new URL(appUrl);
    if (a.protocol !== b.protocol) return false;
    // Ojo: el origen de file:, javascript: o data: es siempre "null"; no sirve para comparar.
    if (a.protocol === 'file:') return a.pathname === b.pathname;
    if (a.protocol === 'http:' || a.protocol === 'https:') return a.origin === b.origin;
    return false;
  } catch {
    return false;
  }
}
