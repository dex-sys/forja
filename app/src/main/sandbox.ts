/**
 * RNF-17: the renderers show code from untrusted APKs, so they run inside Chromium's sandbox.
 * On a system without unprivileged user namespaces (Ubuntu 24.04 restricts them with AppArmor),
 * the AppImage's launcher adds `--no-sandbox` by itself to make the app start. Forja refuses to
 * run that way, and says why and what to do.
 */
export function refusesToRun(hasSwitch: (name: string) => boolean): boolean {
  return hasSwitch('no-sandbox');
}

export const NO_SANDBOX_TITLE = 'Forja needs the Chromium sandbox';

export const NO_SANDBOX_MESSAGE = [
  'Forja shows code from untrusted APKs, so it only runs inside the Chromium sandbox.',
  'It was started with --no-sandbox: the AppImage adds it when the system does not allow',
  'unprivileged user namespaces.',
  '',
  'Allow them for Forja (on Ubuntu 24.04 and later, with an AppArmor profile; see the README,',
  '"Descargar y ejecutar") and start Forja again, without --no-sandbox.',
].join('\n');
