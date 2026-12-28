import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type Settings } from '@shared/settings';
import type { writeAtomic } from './project/atomic-write';
import { MAX_SETTINGS_BYTES, parseSettingsArgs, SETTINGS_FILE, SettingsFile } from './settings';

const chosen: Settings = {
  code: { size: 20, spacing: 'relaxed', ligatures: true },
  jadx: { deobfuscation: true, commentsLevel: 'warn', showInconsistentCode: false },
  memoryGb: 2,
  keepSearched: false,
};
const profile = () => mkdtempSync(join(tmpdir(), 'forja-settings-'));

describe('the settings file (S3-07)', () => {
  it('is read again as it was written, only by its user', async () => {
    const dir = join(profile(), 'new');
    const file = new SettingsFile(dir);
    expect(file.current).toEqual(DEFAULT_SETTINGS);
    await file.set(chosen);
    expect(file.problem).toBeNull();
    expect(statSync(join(dir, SETTINGS_FILE)).mode & 0o777).toBe(0o600);
    expect(readdirSync(dir)).toEqual([SETTINGS_FILE]);
    expect(new SettingsFile(dir).current).toEqual(chosen);
  });

  it('gives the defaults for a file that is broken, too large or not a file', () => {
    const with_ = (put: (path: string) => void) => {
      const dir = profile();
      put(join(dir, SETTINGS_FILE));
      return new SettingsFile(dir).current;
    };
    expect(with_((p) => { writeFileSync(p, '{"code":'); })).toEqual(DEFAULT_SETTINGS);
    expect(with_((p) => { mkdirSync(p); })).toEqual(DEFAULT_SETTINGS);
    // Valid but for its size: the limit is what stops it.
    const large = JSON.stringify(chosen) + ' '.repeat(MAX_SETTINGS_BYTES);
    expect(with_((p) => { writeFileSync(p, large); })).toEqual(DEFAULT_SETTINGS);
    // A pipe with nobody writing would hold the app for ever.
    expect(with_((p) => { execFileSync('mkfifo', [p]); })).toEqual(DEFAULT_SETTINGS);
  });

  it('holds a change it could not write, and says why', async () => {
    const full = Object.assign(new Error('no space'), { code: 'ENOSPC' });
    const write = vi.fn<typeof writeAtomic>(() => Promise.reject(full));
    const dir = profile();
    const file = new SettingsFile(dir, write);
    await file.set(chosen);
    expect(file.current).toEqual(chosen);
    expect(file.problem).toBe('The disk is full.');
    write.mockResolvedValue({ mtimeMs: 0, size: 0 });
    await file.set({ ...chosen, memoryGb: null });
    expect(file.problem).toBeNull();
  });

  it('ends with the last of several quick changes', async () => {
    const dir = profile();
    const file = new SettingsFile(dir);
    for (const size of [15, 16, 17]) {
      void file.set({ ...chosen, code: { ...chosen.code, size } });
    }
    await file.settled();
    const text = readFileSync(join(dir, SETTINGS_FILE), 'utf8');
    expect(JSON.parse(text)).toMatchObject({ code: { size: 17 } });
  });

  it('takes one argument from the window, valid whole', () => {
    expect(parseSettingsArgs([chosen])).toEqual([chosen]);
    expect(() => parseSettingsArgs([])).toThrow();
    expect(() => parseSettingsArgs([chosen, 1])).toThrow();
    expect(() => parseSettingsArgs([{ ...chosen, memoryGb: 1e6 }])).toThrow('memoryGb');
  });
});
