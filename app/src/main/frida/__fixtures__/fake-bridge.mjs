// A bridge that does what the test asks with its flags, or through the name of the device.
import { createInterface } from 'node:readline';

const flags = process.argv.slice(2);
const flag = (name) => flags.find((f) => f.startsWith(`--${name}=`))?.slice(name.length + 3);
const say = (message) => process.stdout.write(`${typeof message === 'string' ? message : JSON.stringify(message)}\n`);
const log = { session: 1, script: 1, cut: false, kind: 'log', level: 'info' };
let cancelled = 0;
let waiting = null;

if (flags.includes('--dies')) {
  console.error('Traceback:\nImportError: libfrida \u001b[2J is broken');
  process.exit(1);
}

const devices = {
  crash() {
    console.error('Segmentation fault');
    process.exit(139);
  },
  /** Things no bridge should say, then a good event and the answer. */
  hostile(id) {
    say('not JSON');
    say('null');
    say('[]');
    say('"text"');
    say({ id: 'x', result: 1 });
    say({ id: 999_999, result: 1 });
    say({ event: 'unknown', params: {} });
    say({ event: 'message' });
    say({ event: 'message', params: { ...log, text: { toString: 'no' } } });
    say({ event: 'message', params: { ...log, session: -1, text: 'x' } });
    say({ event: 'message', params: { ...log, kind: 'other', text: 'x' } });
    say({ event: 'dropped', params: { count: '9' } });
    say({ event: '__proto__', params: null });
    say('['.repeat(200_000));
    say({ event: 'message', params: { ...log, level: 'odd', text: 'still here' } });
    say({ id, result: [] });
  },
  huge(id) {
    process.stdout.write(`{"event":"message","params":{"text":"${'x'.repeat(20 * 1024 * 1024)}"}}\n`);
    say({ id, result: [] });
  },
  wrongShape: (id) => say({ id, result: [{ id: 'com.example', name: 'Example', pid: '12' }] }),
  silent: () => undefined,
  /** Asked to end, it takes a while. */
  slowEnd(id) {
    flags.push('--slow-end');
    say({ id, result: [] });
  },
  cancelled: (id) => say({ id, result: [{ id: 'cancelled', name: '', pid: cancelled }] }),
  fails: (id) => say({ id, error: { code: 'protocol', message: 'other version', line: 4 } }),
  /** Two begin, and it joins the one that is it. */
  begins(id) {
    waiting = id;
    say({ event: 'began', params: { session: 9, pid: 1 } });
    for (const pid of [3, 4]) say({ event: 'began', params: { session: 5, pid } });
  },
  failsOddly: (id) => say({ id, error: 'no' }),
};

createInterface({ input: process.stdin })
  .on('line', (line) => {
    const { id, method, params } = JSON.parse(line);
    if (method === 'cancel') cancelled++;
    else if (method === 'detach') say({ id, result: {} });
    else if (method === 'began') {
      say({ id, result: {} });
      if (params.ours) say({ id: waiting, result: { pid: params.pid } });
    }
    else if (method === 'hello') {
      if (flags.includes('--no-module')) {
        say({ id, error: { code: 'no-frida', message: "ModuleNotFoundError: No module named 'frida'" } });
      } else if (!flags.includes('--mute')) {
        say({ id, result: { frida: flag('version') ?? '17.31.1', python: '3.13.5', java: true } });
      }
    } else devices[params.device]?.(id);
  })
  .on('close', () => {
    if (flags.includes('--slow-end')) setTimeout(() => process.exit(0), 200);
    else if (!flags.includes('--stays')) process.exit(0);
  });
if (flags.includes('--stays')) setInterval(() => undefined, 1000);
