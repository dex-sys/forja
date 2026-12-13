import { resolve } from 'node:path';

/**
 * The file passed on the command line (`forja app.apk`), as an absolute path, or `null`.
 * Packaged, argv is [forja, ...args]; in development it is [electron, app path, ...args].
 * Options (`--ozone-platform=wayland`, Chromium's own) are skipped; `--` ends them.
 */
export function fileFromArgv(argv: readonly string[], packaged: boolean, cwd: string): string | null {
  const args = argv.slice(packaged ? 1 : 2);
  let options = true;
  for (const arg of args) {
    if (options && arg === '--') {
      options = false;
      continue;
    }
    if (options && arg.startsWith('-')) continue;
    if (arg.length === 0) continue;
    return resolve(cwd, arg);
  }
  return null;
}
