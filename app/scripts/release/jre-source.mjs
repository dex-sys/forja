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
import { fileURLToPath } from 'node:url';
import { jreOrigin } from '../licences.mjs';

const args = process.argv.slice(2);
const check = args.includes('--check');
const out = args.find((a) => a !== '--check');
if (!out) throw new Error('Usage: jre-source.mjs <out dir> [--check]');

const jre = join(dirname(fileURLToPath(import.meta.url)), '../../../engine/server/build/jre');
const origin = jreOrigin(readFileSync(join(jre, 'release'), 'utf8'));
if (!origin) throw new Error('The JRE is not Eclipse Temurin: its source is not known, do not distribute it.');

async function get(url, method = 'GET') {
  const response = await fetch(url, { method, signal: AbortSignal.timeout(300_000) });
  if (!response.ok) throw new Error(`${url}: ${String(response.status)}`);
  return response;
}

const [expected, name] = (await (await get(`${origin.url}.sha256.txt`)).text()).trim().split(/\s+/);
if (!/^[0-9a-f]{64}$/.test(expected) || name !== origin.file) {
  throw new Error(`Unexpected checksum file for ${origin.file}`);
}
if (check) {
  await get(origin.url, 'HEAD');
  console.log(`jre-source: ${origin.file} is there`);
} else {
  mkdirSync(out, { recursive: true });
  const target = join(out, origin.file);
  const partial = `${target}.part`;
  const hash = createHash('sha256');
  const hashing = new Transform({
    transform(chunk, _encoding, done) {
      hash.update(chunk);
      done(null, chunk);
    },
  });
  try {
    await pipeline((await get(origin.url)).body, hashing, createWriteStream(partial));
    const actual = hash.digest('hex');
    if (actual !== expected) throw new Error(`${origin.file}: SHA-256 ${actual}, expected ${expected}`);
    renameSync(partial, target);
  } finally {
    rmSync(partial, { force: true });
  }
  console.log(`jre-source: ${target}`);
}
