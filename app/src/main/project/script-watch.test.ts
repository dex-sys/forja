import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScriptWatch } from './script-watch';

describe('watching the scripts', () => {
  let dir = '';
  const changed = vi.fn();
  let watch = new ScriptWatch(changed);
  const make = (name: string) => fs.mkdir(join(dir, name, 'scripts'), { recursive: true });
  const quiet = () => new Promise((done) => setTimeout(done, 400));
  beforeEach(async () => {
    dir = await fs.mkdtemp(join(tmpdir(), 'forja-watch-'));
    changed.mockClear();
    watch = new ScriptWatch(changed);
  });
  afterEach(async () => {
    watch.stop();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('tells once of several changes together, and no more once it stops', async () => {
    await make('a');
    await watch.follow(join(dir, 'a'));
    await fs.writeFile(join(dir, 'a', 'scripts', 'x.js'), '1');
    await fs.writeFile(join(dir, 'a', 'scripts', 'x.js'), '2');
    await vi.waitFor(() => {
      expect(changed).toHaveBeenCalledTimes(1);
    }, 5000);
    await watch.follow(null);
    await fs.writeFile(join(dir, 'a', 'scripts', 'x.js'), '3');
    await quiet();
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('goes on with a folder deleted and made again', async () => {
    await make('a');
    await watch.follow(join(dir, 'a'));
    await fs.rm(join(dir, 'a', 'scripts'), { recursive: true });
    await make('a');
    await vi.waitFor(() => {
      expect(changed).toHaveBeenCalledTimes(1);
    }, 5000);
    await fs.writeFile(join(dir, 'a', 'scripts', 'x.js'), '1');
    await vi.waitFor(() => {
      expect(changed).toHaveBeenCalledTimes(2);
    }, 5000);
  });

  it('starts once the folder is there, and does not follow a link', async () => {
    await watch.follow(join(dir, 'a'));
    await make('a');
    await watch.follow(join(dir, 'a'));
    await fs.writeFile(join(dir, 'a', 'scripts', 'x.js'), '1');
    await vi.waitFor(() => {
      expect(changed).toHaveBeenCalledTimes(1);
    }, 5000);
    await make('real');
    await fs.symlink(join(dir, 'real'), join(dir, 'link'));
    await watch.follow(join(dir, 'link'));
    await fs.writeFile(join(dir, 'real', 'scripts', 'x.js'), '1');
    await quiet();
    expect(changed).toHaveBeenCalledTimes(1);
  });
});
