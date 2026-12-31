/** Projects in one file (ADR-0011) for the tests, read and written without the code of the app. */
import { readFileSync, writeFileSync } from 'node:fs';
import { crc32, inflateRawSync } from 'node:zlib';

/** What each file in the ZIP says. */
export function unzip(path: string): Record<string, string> {
  const zip = readFileSync(path);
  const files: Record<string, string> = {};
  let at = zip.readUInt32LE(zip.length - 6);
  while (zip.readUInt32LE(at) === 0x02014b50) {
    const length = zip.readUInt16LE(at + 28);
    const name = zip.toString('utf8', at + 46, at + 46 + length);
    const local = zip.readUInt32LE(at + 42);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + zip.readUInt32LE(at + 20));
    files[name] = String(zip.readUInt16LE(at + 10) === 8 ? inflateRawSync(data) : data);
    at += 46 + length + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return files;
}

/** Its JSON. */
export const projectJson = (path: string): string => unzip(path)['project.json'] ?? '';

/** What its scripts say, by their names. */
export const scriptsOf = (path: string): Record<string, string> =>
  Object.fromEntries(
    Object.entries(unzip(path)).flatMap(([name, text]) =>
      name.startsWith('scripts/') ? [[name.slice('scripts/'.length), text]] : [],
    ),
  );

export function writeProject(path: string, json: string, scripts: Record<string, string> = {}): void {
  const files = [['project.json', json], ...Object.entries(scripts).map(([name, text]) => [`scripts/${name}`, text])];
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const [name = '', text = ''] of files) {
    const [called, data] = [Buffer.from(name), Buffer.from(text)];
    const said = Buffer.alloc(26);
    said.writeUInt32LE(crc32(data), 10);
    said.writeUInt32LE(data.length, 14);
    said.writeUInt32LE(data.length, 18);
    said.writeUInt16LE(called.length, 22);
    const [local, central, place] = [Buffer.from('PK\x03\x04'), Buffer.from('PK\x01\x02\0\0'), Buffer.alloc(14)];
    place.writeUInt32LE(at, 10);
    parts.push(local, said, called, data);
    list.push(central, said, place, called);
    at += local.length + said.length + called.length + data.length;
  }
  const central = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(at, 16);
  writeFileSync(path, Buffer.concat([...parts, central, end]));
}
