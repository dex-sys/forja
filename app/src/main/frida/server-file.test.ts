import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ServerError, ServerFiles } from './server-file';

const XZ = Buffer.from([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00]);
const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');

/** The start of a program of Android; 183 is arm64, 62 x86_64. */
function elf(machine: number, more = 'server'): Buffer {
  const header = Buffer.alloc(64);
  header.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
  header.writeUInt16LE(3, 16);
  header.writeUInt16LE(machine, 18);
  return Buffer.concat([header, Buffer.from(more)]);
}
/** Not a real one: what unpacks here only takes its start away. */
const packed = (data: Buffer) => Buffer.concat([XZ, data]);

let dir: string;
let folder: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'forja-server-'));
  folder = join(dir, 'kept');
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const unpack = (from: string, to: string) => {
  writeFileSync(to, readFileSync(from).subarray(XZ.length));
  return Promise.resolve();
};
const files = (more: object = {}) => new ServerFiles({ folder, unpack, ...more });
function put(name: string, data: Buffer): string {
  writeFileSync(join(dir, name), data);
  return join(dir, name);
}
const why = async (work: Promise<unknown>) => {
  const e: unknown = await work.then(
    () => undefined,
    (error: unknown) => error,
  );
  return e instanceof ServerError ? e.why : e;
};
/** What is left in the folder of Forja. */
const left = () => (existsSync(folder) ? readdirSync(folder).sort() : []);

describe('a file of the user', () => {
  it('is copied, and found again by another Forja', async () => {
    const from = put('mine', elf(183));
    const taken = await files().take('arm64-v8a', from);
    expect(taken).toMatchObject({ version: null, sha256: sha256(elf(183)) });
    expect(readFileSync(taken.path)).toEqual(elf(183));
    expect(existsSync(from)).toBe(true);
    expect(files().find('arm64-v8a')).toEqual(taken);
    expect(files().find('x86_64')).toBeNull();
  });

  it('may come in its .xz', async () => {
    const taken = await files().take('x86_64', put('mine.xz', packed(elf(62))));
    expect(readFileSync(taken.path)).toEqual(elf(62));
  });

  it('remembers the version that the device said', async () => {
    const kept = files();
    kept.known(await kept.take('arm64-v8a', put('mine', elf(183))), '17.31.1');
    expect(files().find('arm64-v8a')?.version).toBe('17.31.1');
  });

  it('is refused for another processor, and the one there was stays', async () => {
    const kept = files();
    const good = await kept.take('arm64-v8a', put('good', elf(183)));
    expect(await why(kept.take('arm64-v8a', put('bad', elf(62))))).toBe('other-arch');
    expect(kept.find('arm64-v8a')).toEqual(good);
    expect(left()).toHaveLength(2);
  });

  it.each([
    ['text', Buffer.from('#!/bin/sh\necho hello, this is no program of Android at all, really\n')],
    ['nothing', Buffer.alloc(0)],
  ])('is refused if it is %s', async (_what, data) => {
    expect(await why(files().take('arm64-v8a', put('odd', data)))).toBe('not-server');
    expect(left()).toEqual([]);
  });

  it('says why it could not be read', async () => {
    expect(await why(files().take('arm64-v8a', join(dir, 'gone')))).toBe('file');
    const damaged = files({ unpack: () => Promise.reject(new Error('The .xz file is damaged')) });
    await expect(damaged.take('arm64-v8a', put('a.xz', packed(elf(183))))).rejects.toMatchObject({
      why: 'file',
      message: 'The .xz file is damaged',
    });
    expect(left()).toEqual([]);
  });

  it('is refused for a processor that Frida does not have', async () => {
    expect(await why(files().take('riscv64', put('mine', elf(243))))).toBe('other-arch');
    expect(files().find('riscv64')).toBeNull();
  });

  it('counts as none if what is known of it is damaged', async () => {
    const kept = files();
    const { path } = await kept.take('arm64-v8a', put('mine', elf(183)));
    writeFileSync(`${path}.json`, '{"sha256": "short"}');
    expect(kept.find('arm64-v8a')).toBeNull();
    writeFileSync(`${path}.json`, '{');
    expect(kept.find('arm64-v8a')).toBeNull();
  });

  it('is gone once it is forgotten', async () => {
    const kept = files();
    kept.forget(await kept.take('arm64-v8a', put('mine', elf(183))));
    expect(left()).toEqual([]);
  });
});

describe('the one that Frida publishes', () => {
  const NAME = 'frida-server-17.31.1-android-arm64.xz';
  const good = packed(elf(183, 'x'.repeat(200_000)));
  let server: Server;
  let base: string;
  let asked: { url: string; agent: string | undefined }[];
  let asset: Record<string, unknown> | null;
  let send: (response: ServerResponse) => void;
  let release: (response: ServerResponse) => void;

  beforeEach(async () => {
    asked = [];
    server = createServer((request, response) => {
      asked.push({ url: request.url ?? '', agent: request.headers['user-agent'] });
      if (request.url === '/file') send(response);
      else if (request.url === '/tags/17.31.1') release(response);
      else response.writeHead(404).end();
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    asset = { name: NAME, size: good.length, digest: `sha256:${sha256(good)}`, browser_download_url: `${base}/file` };
    send = (response) => response.end(good);
    release = (response) => response.end(JSON.stringify({ assets: asset ? [asset] : [] }));
  });
  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  });

  const get = (more: object = {}, version = '17.31.1', signal = new AbortController().signal, onProgress = vi.fn()) =>
    files({ releases: `${base}/tags/`, ...more }).download('arm64-v8a', version, onProgress, signal);

  it('is downloaded, checked and remembered with its version', async () => {
    const onProgress = vi.fn();
    const file = await get({}, '17.31.1', undefined, onProgress);
    expect(file.version).toBe('17.31.1');
    expect(files().find('arm64-v8a')).toEqual(file);
    expect(onProgress).toHaveBeenLastCalledWith(good.length, good.length);
    expect(left()).toHaveLength(2);
  });

  it('is asked for without a word about Forja or its user', async () => {
    await get();
    expect(asked).toEqual([
      { url: '/tags/17.31.1', agent: 'frida-server-download' },
      { url: '/file', agent: 'frida-server-download' },
    ]);
  });

  it('is deleted if its SHA-256 is another', async () => {
    const other = Buffer.from(good);
    other[1_000] = 0;
    send = (response) => response.end(other);
    expect(await why(get())).toBe('bad-sum');
    expect(left()).toEqual([]);
  });

  it('is cut as soon as it is longer than it should be', async () => {
    send = (response) => {
      const more = () => {
        if (!response.destroyed) response.write(good, () => setTimeout(more, 1));
      };
      more();
    };
    expect(await why(get())).toBe('bad-sum');
    expect(left()).toEqual([]);
  });

  it('is not downloaded when there is nothing to check it with', async () => {
    delete asset?.digest;
    expect(await why(get())).toBe('no-sum');
    expect(asked).toHaveLength(1);
  });

  it('may not be there', async () => {
    expect(await why(get({}, '17.99.0'))).toBe('not-published');
    asset = null;
    expect(await why(get())).toBe('not-published');
    for (const odd of ['../../x', '17.3.0.dev5']) expect(await why(get({}, odd))).toBe('not-published');
  });

  it('says that there is no network, and why', async () => {
    // One that nobody listens on any more.
    const gone = createServer();
    await new Promise<void>((done) => gone.listen(0, '127.0.0.1', done));
    const { port } = gone.address() as AddressInfo;
    await new Promise((done) => gone.close(done));
    await expect(get({ releases: `http://127.0.0.1:${port}/tags/` })).rejects.toMatchObject({
      why: 'network',
      message: expect.stringContaining('ECONNREFUSED') as string,
    });
    send = (response) => response.writeHead(503).end();
    await expect(get()).rejects.toMatchObject({ why: 'network', message: 'HTTP 503' });
  });

  it('gives up when the network goes silent half way, or is cut', async () => {
    send = (response) => void response.write(good.subarray(0, 1_000));
    await expect(get({ silenceMs: 100 })).rejects.toMatchObject({ why: 'network', message: 'It does not answer.' });
    send = (response) => {
      response.writeHead(200, { 'content-length': good.length });
      response.write(good.subarray(0, 1_000), () => response.destroy());
    };
    expect(await why(get())).toBe('network');
    expect(left()).toEqual([]);
  });

  it('stops when it is cancelled, and leaves nothing', async () => {
    const given = new AbortController();
    send = (response) => void response.write(good.subarray(0, 1_000));
    const work = get({}, '17.31.1', given.signal, vi.fn(() => { given.abort(); }));
    const e = await why(work);
    expect(e).not.toBeUndefined();
    expect(e).not.toBe('network');
    expect(left()).toEqual([]);
  });

  it('takes a cut or odd answer for the network, not for a file that is not published', async () => {
    release = (response) => {
      response.writeHead(200, { 'content-length': 1_000 });
      response.write('{"assets": [', () => response.destroy());
    };
    expect(await why(get())).toBe('network');
    release = (response) => void response.write('{"assets": [');
    await expect(get({ silenceMs: 100 })).rejects.toMatchObject({ why: 'network', message: 'It does not answer.' });
    release = (response) => response.end('<html>Accept the terms</html>');
    expect(await why(get())).toBe('network');
  });

  it('waits as long as a slow answer goes on', async () => {
    release = (response) => {
      const text = JSON.stringify({ assets: [asset] });
      let at = 0;
      const more = setInterval(() => {
        response.write(text.slice(at, (at += 60)));
        if (at < text.length) return;
        clearInterval(more);
        response.end();
      }, 60);
    };
    expect(await why(get({ silenceMs: 200 }))).toBeUndefined();
  });

  it('may be asked for twice at once, and one that is given up leaves the other alone', async () => {
    const slow = { unpack: async (from: string, to: string) => {
      await new Promise((done) => setTimeout(done, 80));
      await unpack(from, to);
    } };
    const given = new AbortController();
    const first = get(slow, '17.31.1', given.signal);
    const all = Promise.all([get(slow), get(slow)]);
    given.abort();
    await expect(first).rejects.toBeDefined();
    await all;
    expect(files().find('arm64-v8a')?.version).toBe('17.31.1');
    expect(left()).toHaveLength(2);
  });

  it.skipIf(process.getuid?.() === 0)('does not blame the network for the disk', async () => {
    mkdirSync(folder, { mode: 0o500 });
    try {
      expect(await why(get())).toBe('file');
      expect(asked).toEqual([]);
    } finally {
      chmodSync(folder, 0o700);
    }
  });

  it('takes away what a killed Forja left, once it is old', async () => {
    mkdirSync(join(folder, 'new-old'), { recursive: true });
    mkdirSync(join(folder, 'new-now'));
    utimesSync(join(folder, 'new-old'), 1, 1);
    await get();
    expect(left().filter((name) => name.startsWith('new-'))).toEqual(['new-now']);
  });

  it('leaves the file of before when it goes wrong', async () => {
    const before = await files().take('arm64-v8a', put('mine', elf(183)));
    copyFileSync(before.path, join(dir, 'copy'));
    delete asset?.digest;
    await why(get());
    expect(files().find('arm64-v8a')).toEqual(before);
  });
});
