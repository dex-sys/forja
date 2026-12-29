import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { APPROVED_FILE, ApprovedScripts } from './approved-scripts';

describe('the scripts the user has read', () => {
  let dir = '';
  let file = '';
  beforeEach(async () => {
    dir = await fs.mkdtemp(join(tmpdir(), 'forja-approved-'));
    file = join(dir, APPROVED_FILE);
  });
  afterEach(() => fs.rm(dir, { recursive: true, force: true }));

  it('knows them by script and by text, also another day', async () => {
    const one = new ApprovedScripts(dir);
    expect(await one.has('a', 'x')).toBe(false);
    await one.add('a', 'x');
    await one.add('a', 'y');
    for (const known of [one, new ApprovedScripts(dir)]) {
      expect(await known.has('a', 'x')).toBe(true);
      expect(await known.has('a', 'y')).toBe(true);
      expect(await known.has('a', 'z')).toBe(false);
      expect(await known.has('b', 'x')).toBe(false);
    }
    expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
    // What they say is not kept.
    expect(await fs.readFile(file, 'utf8')).not.toContain('"x"');
  });

  it('keeps the last versions of each', async () => {
    const known = new ApprovedScripts(dir);
    for (let i = 0; i <= 20; i++) await known.add('a', String(i));
    expect(await known.has('a', '0')).toBe(false);
    expect(await known.has('a', '1')).toBe(true);
    expect(await known.has('a', '20')).toBe(true);
  });

  it.each(['', '{', '[]', '{"scripts":{}}', '{"scripts":[["a","x"],["a",["x"]],3,[1,[]]]}'])(
    'approves nothing with a file that is not its own: %s',
    async (content) => {
      await fs.writeFile(file, content);
      const known = new ApprovedScripts(dir);
      expect(await known.has('a', 'x')).toBe(false);
      await known.add('a', 'x');
      expect(await new ApprovedScripts(dir).has('a', 'x')).toBe(true);
    },
  );

  it('goes on when it cannot be written', async () => {
    const known = new ApprovedScripts(dir, () => Promise.reject(new Error('full')));
    await known.add('a', 'x');
    expect(await known.has('a', 'x')).toBe(true);
    expect(await new ApprovedScripts(dir).has('a', 'x')).toBe(false);
  });
});
