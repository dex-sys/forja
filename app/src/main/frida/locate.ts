import { closeSync, openSync, readSync, statSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';

export interface FridaCommand {
  readonly command: string;
  readonly args: readonly string[];
  readonly env: NodeJS.ProcessEnv;
}

/** Why Frida cannot be used, for the panel. */
export class FridaUnavailableError extends Error {
  constructor(
    readonly reason: 'missing' | 'broken',
    message: string,
  ) {
    super(message);
  }
}

export interface LocateFridaOptions {
  readonly isPackaged: boolean;
  /** `app.getAppPath()`: the app/ folder in development. */
  readonly appPath: string;
  readonly resourcesPath: string;
  readonly home: string;
  readonly env: NodeJS.ProcessEnv;
}

/**
 * How to run the bridge: with the Python that runs the user's `frida` (ADR-0008), which is in the
 * first line of that file. `FORJA_FRIDA_PYTHON` says another one.
 */
export function fridaCommand(o: LocateFridaOptions): FridaCommand {
  const script = join(o.isPackaged ? o.resourcesPath : o.appPath, 'bridge', 'forja-frida.py');
  const told = o.env.FORJA_FRIDA_PYTHON;
  const command = told === undefined || told === '' ? pythonOfFrida(o) : told;
  return { command, args: [script], env: o.env };
}

function pythonOfFrida(o: LocateFridaOptions): string {
  const folders = (o.env.PATH ?? '').split(delimiter);
  // Where pipx and pip leave it: a session opened from the desktop may not have it in its PATH.
  folders.push(join(o.home, '.local', 'bin'));
  const found = find('frida', folders);
  if (!found) throw new FridaUnavailableError('missing', 'Frida is not installed on this computer.');
  const python = interpreter(firstBytes(found), folders);
  if (!python) {
    throw new FridaUnavailableError(
      'broken',
      `Forja cannot tell which Python runs ${found}. Set FORJA_FRIDA_PYTHON to it.`,
    );
  }
  return python;
}

/** Only in absolute folders: one relative to where Forja was opened could be anybody's. */
export function find(name: string, folders: readonly string[]): string | undefined {
  return folders
    .filter((folder) => isAbsolute(folder))
    .map((folder) => join(folder, name))
    .find((file) => {
      try {
        const stat = statSync(file);
        return stat.isFile() && (stat.mode & 0o111) !== 0;
      } catch {
        return false;
      }
    });
}

/** The start of a file; empty if it cannot be read. */
function firstBytes(file: string): string {
  let fd: number | undefined;
  try {
    fd = openSync(file, 'r');
    const bytes = Buffer.alloc(4096);
    return bytes.toString('utf8', 0, readSync(fd, bytes, 0, bytes.length, 0));
  } catch {
    return '';
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** The Python a script starts with: `#!/path/python`, `#!/usr/bin/env python3`, or pip's `exec`. */
function interpreter(start: string, folders: readonly string[]): string | undefined {
  const [first = '', second = ''] = start.split(/\r?\n/);
  if (!first.startsWith('#!')) return undefined;
  const line = first.slice(2).trim();
  const byName = /^\S*\/env\s+(?:-S\s+)?(python[\d.]*)(?:\s|$)/.exec(line)?.[1];
  if (byName) return find(byName, folders);
  // pip, when the path has spaces or is too long for a first line: '''exec' "/a path/python" …
  if (/^\S*\/(?:ba|da)?sh$/.test(line)) {
    const run = /^'''exec' (?:"([^"]+)"|(\S+)) /.exec(second);
    return python(run?.[1] ?? run?.[2]);
  }
  return python(/^(\S+)/.exec(line)?.[1]);
}

const python = (path: string | undefined): string | undefined =>
  path !== undefined && isAbsolute(path) && /\/(?:python|pypy)[\d.]*$/.test(path) ? path : undefined;
