import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fridaCommand } from './locate';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'forja-frida-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function program(folder: string, name: string, text: string, mode = 0o755): string {
  mkdirSync(join(root, folder), { recursive: true });
  const file = join(root, folder, name);
  writeFileSync(file, text);
  chmodSync(file, mode);
  return file;
}

const locate = (env: NodeJS.ProcessEnv, isPackaged = false) =>
  fridaCommand({ isPackaged, appPath: '/app', resourcesPath: '/resources', home: join(root, 'home'), env });

describe('fridaCommand', () => {
  it.each([
    ['pipx', '#!/venvs/frida tools/bin/python\n', '/venvs/frida'],
    ['a version', '#!/usr/bin/python3.13 -sP\nimport sys\n', '/usr/bin/python3.13'],
    ['pip, a long path', "#!/bin/sh\n'''exec' \"/a b/python3\" \"$0\" \"$@\"\n' '''\n", '/a b/python3'],
    ['pip, without quotes', "#!/bin/sh\n'''exec' /ab/python3 \"$0\" \"$@\"\n' '''\n", '/ab/python3'],
  ])('uses the Python of the first line: %s', (what, text, python) => {
    program('bin', 'frida', text);
    if (what === 'pipx') {
      // Cut at the space: that is not a Python, and it is not run.
      expect(() => locate({ PATH: join(root, 'bin') })).toThrow('cannot tell which Python');
      return;
    }
    expect(locate({ PATH: join(root, 'bin') }).command).toBe(python);
  });

  it('looks for the Python that env would find', () => {
    program('bin', 'frida', '#!/usr/bin/env python3\n');
    const python = program('other', 'python3', '');
    expect(locate({ PATH: `${join(root, 'bin')}:${join(root, 'other')}` }).command).toBe(python);
  });

  it('looks where pipx leaves it, though it is not in the PATH', () => {
    program('home/.local/bin', 'frida', '#!/venv/bin/python\n');
    expect(locate({}).command).toBe('/venv/bin/python');
  });

  it.each(['', '.', 'bin'])('does not look in a folder that depends on where it is opened: "%s"', (folder) => {
    program('bin', 'frida', '#!/venv/bin/python\n');
    const before = process.cwd();
    process.chdir(join(root, folder === 'bin' ? '' : 'bin'));
    try {
      expect(() => locate({ PATH: folder })).toThrow(expect.objectContaining({ reason: 'missing' }));
    } finally {
      process.chdir(before);
    }
  });

  it('passes over what cannot be run', () => {
    program('bin', 'frida', '#!/one/python\n', 0o644);
    mkdirSync(join(root, 'folder', 'frida'), { recursive: true });
    program('good', 'frida', '#!/good/python\n');
    const path = ['bin', 'folder', 'good'].map((f) => join(root, f)).join(':');
    expect(locate({ PATH: path }).command).toBe('/good/python');
  });

  it.each(['', 'ELF\0\0', '#!/bin/bash\nexec something\n', '#!python\n', '#!/usr/bin/env ruby\n'])(
    'says so when it cannot tell which Python runs it',
    (text) => {
      program('bin', 'frida', text);
      expect(() => locate({ PATH: join(root, 'bin') })).toThrow(
        expect.objectContaining({ reason: 'broken' }),
      );
    },
  );

  it('takes an empty variable as one that is not there', () => {
    program('bin', 'frida', '#!/venv/bin/python\n');
    expect(locate({ PATH: join(root, 'bin'), FORJA_FRIDA_PYTHON: '' }).command).toBe('/venv/bin/python');
  });

  it('takes the Python it is told, and the bridge from where it is packaged', () => {
    const env = { FORJA_FRIDA_PYTHON: '/mine/python' };
    expect(locate(env)).toEqual({ command: '/mine/python', args: ['/app/bridge/forja-frida.py'], env });
    expect(locate(env, true).args).toEqual(['/resources/bridge/forja-frida.py']);
  });
});
