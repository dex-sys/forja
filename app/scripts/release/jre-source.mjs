// The source code of the JRE that ships (GPLv2, RNF-19): downloads the archive Eclipse Adoptium
// publishes for that very build, checks its SHA-256 and leaves it in <out dir>, to be attached to
// the release. Fails if the JRE is not Eclipse Temurin or its source is not there.
//
// Usage, after `./gradlew :server:jre`: node scripts/release/jre-source.mjs <out dir> [--check]
// With --check, only makes sure that the archive and its checksum can be had, as on a pull request.
import { createHash } from 'node:crypto';
import { createWriteStream, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { jreOrigin } from '../licences.mjs';

const args = process.argv.slice(2);
const check = args.includes('--check');
const out = args.find((a) => a !== '--check');
if (!out) throw new Error('Usage: jre-source.mjs <out dir> [--check]');

const jre = join(dirname(fileURLToPath(import.meta.url)), '../../../engine/server/build/jre');
const origin = jreOrigin(readFileSync(join(jre, 'release'), 'utf8'));
if (!origin) throw new Error('The JRE is not Eclipse Temurin: its source is not known, do not distribute it.');

/** Tried again after a failure that may pass: the network's, 429 and 5xx. */
async function retrying(work) {
  for (let wait = 5_000; ; wait *= 3) {
    try {
      return await work();
    } catch (error) {
      if (error.final || wait > 45_000) throw error;
      console.warn(`jre-source: ${error.message}; again in ${String(wait / 1000)} s`);
      await setTimeout(wait);
    }
  }
}

async function get(url, method = 'GET') {
  const response = await fetch(url, { method, signal: AbortSignal.timeout(300_000) });
  if (response.ok) return response;
  const error = new Error(`${url}: ${String(response.status)}`);
  error.final = response.status < 500 && response.status !== 429;
  throw error;
}

const [expected, name] = (await retrying(async () => (await get(`${origin.url}.sha256.txt`)).text())).trim().split(/\s+/);
if (!/^[0-9a-f]{64}$/.test(expected) || name !== origin.file) {
  throw new Error(`Unexpected checksum file for ${origin.file}`);
}
if (check) {
  await retrying(() => get(origin.url, 'HEAD'));
  console.log(`jre-source: ${origin.file} is there`);
} else {
  mkdirSync(out, { recursive: true });
  const target = join(out, origin.file);
  const partial = `${target}.part`;
  const download = async () => {
    const hash = createHash('sha256');
    const hashing = new Transform({
      transform(chunk, _encoding, done) {
        hash.update(chunk);
        done(null, chunk);
      },
    });
    await pipeline((await get(origin.url)).body, hashing, createWriteStream(partial));
    return hash.digest('hex');
  };
  try {
    const actual = await retrying(download);
    if (actual !== expected) throw new Error(`${origin.file}: SHA-256 ${actual}, expected ${expected}`);
    renameSync(partial, target);
  } finally {
    rmSync(partial, { force: true });
  }
  console.log(`jre-source: ${target}`);
}
