// The bridge that ships, with a real Frida and on a normal process of this computer: neither CI
// nor every machine has a phone. Without Frida it is left out, except where FORJA_FRIDA_REQUIRED
// says that it has to be there (CI).
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MIN_FRIDA, type FridaEvent, type FridaMessage } from '@shared/frida';
import { FridaBridge, OWN_SCRIPT } from './frida-bridge';
import { type FridaCommand, fridaCommand } from './locate';

const APP = fileURLToPath(new URL('../../../', import.meta.url));
const LOCAL = fileURLToPath(new URL('./__fixtures__/local-bridge.py', import.meta.url));

function located(): FridaCommand | undefined {
  try {
    return fridaCommand({
      isPackaged: false,
      appPath: APP,
      resourcesPath: '',
      home: homedir(),
      env: process.env,
    });
  } catch {
    return undefined;
  }
}
const real = located();
const required = process.env.FORJA_FRIDA_REQUIRED === '1';

it.runIf(required)('there is a Frida to test with', () => {
  expect(real).toBeDefined();
});

const PACKED_HELLO = '/Td6WFoAAATm1rRGAgAhARYAAAB0L+WjAQAEaGVsbG8AAAAAsTe52+XaHpsAAR0FuC2Arx+2830BAAAAAARZWg==';

/** With the first Frida 17, which cannot interrupt a script, nor says the column of an error. */
const OLDEST = process.env.FORJA_FRIDA_OLDEST === '1';

describe.skipIf(!real)('the bridge, with Frida', () => {
  const local = 'local';
  let bridge: FridaBridge;
  let target: ChildProcess;
  let session: number;
  let events: FridaEvent[] = [];

  const messages = (): FridaMessage[] =>
    events.flatMap((event) => (event.kind === 'message' ? [event.message] : []));
  const until = (check: () => boolean) => expect.poll(check, { timeout: 10_000, interval: 20 }).toBe(true);
  const load = (source: string, script = 1) => bridge.load(session, script, 'mine.js', source);

  beforeAll(async () => {
    bridge = new FridaBridge(() => ({
      command: real?.command ?? '',
      args: [LOCAL, ...(real?.args ?? [])],
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
    }));
    bridge.onEvent((event) => events.push(event));
    expect(await bridge.start()).toMatchObject({ state: 'ready', info: { java: true } });
  }, 30_000);
  afterAll(async () => {
    await bridge.stop();
  });

  beforeEach(async () => {
    events = [];
    // It has started once it gives back what it is given: Frida cannot join one that is starting.
    target = spawn('/bin/cat', { stdio: ['pipe', 'pipe', 'ignore'] });
    target.stdin?.write('up');
    if (target.stdout) await once(target.stdout, 'data');
    session = bridge.newSession();
    await bridge.attach(session, local, target.pid ?? 0);
  });
  afterEach(async () => {
    await bridge.detach(session).catch(() => undefined);
    target.kill('SIGKILL');
  });

  it('is a Frida that Forja can use', () => {
    const { status } = bridge;
    expect(status.state === 'ready' && Number.parseInt(status.info.frida, 10)).toBeGreaterThanOrEqual(MIN_FRIDA);
  });

  it('sees the device and its processes', async () => {
    expect(await bridge.devices()).toEqual([{ id: local, name: 'Local System' }]);
    expect(await bridge.device(local)).toMatchObject({ access: 'full', apiLevel: null });
    expect(await bridge.processes(local)).toContainEqual({ pid: target.pid, name: 'cat' });
    await expect(bridge.device('another')).rejects.toMatchObject({ code: 'no-device' });
  });

  it('asks a device from the start each time, and the sessions go on', async () => {
    await load(`setInterval(() => console.log('here'), 20);`);
    for (let i = 0; i < 5; i++) expect(await bridge.device(local)).toMatchObject({ access: 'full' });
    events = [];
    await until(() => messages().length > 2);
    expect(events.every((e) => e.kind === 'message')).toBe(true);
    await bridge.unload(session, 1);
  });

  it('never offers this computer as it ships, not even by its name', async () => {
    const shipped = new FridaBridge(() => real ?? { command: '', args: [], env: {} });
    try {
      expect(await shipped.start()).toMatchObject({ state: 'ready' });
      expect((await shipped.devices()).map((d) => d.id)).not.toContain(local);
      for (const id of [local, 'socket', 'barebone']) {
        const refused = expect.objectContaining({ code: 'no-device' });
        await expect(shipped.device(id)).rejects.toEqual(refused);
        await expect(shipped.attach(shipped.newSession(), id, target.pid ?? 0)).rejects.toEqual(refused);
        await expect(shipped.spawn(shipped.newSession(), id, '/bin/true')).rejects.toEqual(refused);
      }
    } finally {
      await shipped.stop();
    }
  });

  it('takes a file out of its .xz, and says that one is damaged', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'forja-xz-'));
    try {
      const [from, to] = [join(dir, 'a.xz'), join(dir, 'a')];
      // `hello`, packed with xz.
      const packed = Buffer.from(PACKED_HELLO, 'base64');
      writeFileSync(from, packed);
      await bridge.unpack(from, to);
      expect(readFileSync(to, 'utf8')).toBe('hello');
      writeFileSync(from, packed.subarray(0, -8));
      await expect(bridge.unpack(from, to)).rejects.toMatchObject({ code: 'damaged' });
      packed[30] = (packed[30] ?? 0) ^ 0xff;
      writeFileSync(from, packed);
      await expect(bridge.unpack(from, to)).rejects.toMatchObject({ code: 'damaged' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('gives what a script logs and sends', async () => {
    await load(`console.log('one', 2); console.warn('w'); console.error('e');
      send({ pin: '1234', list: [1, null] }, new Uint8Array([0, 1, 255]).buffer); send(undefined);`);
    await until(() => messages().length === 5);
    const from = { session, script: 1, cut: false };
    expect(messages()).toEqual([
      { ...from, kind: 'log', level: 'info', text: 'one 2' },
      { ...from, kind: 'log', level: 'warning', text: 'w' },
      { ...from, kind: 'log', level: 'error', text: 'e' },
      { ...from, kind: 'send', json: '{"pin": "1234", "list": [1, null]}', data: 'AAH/', dataSize: 3 },
      { ...from, kind: 'send', json: '', data: null, dataSize: 0 },
    ]);
  });

  it.each([
    ['the first line', `/* Java */ throw new Error('x')`, 1, 18],
    ['a later one', `Java.available;\n\n  throw new Error('x')`, 3, 9],
    ['without Java', `\nthrow new Error('x')`, 2, 16],
  ])('gives an error where the user wrote it: %s', async (_what, source, line, about) => {
    await load(source);
    await until(() => messages().length === 1);
    const [error] = messages();
    expect(error).toMatchObject({ kind: 'error', text: 'Error: x', line });
    const column = error?.kind === 'error' ? (error.column ?? 0) : 0;
    if (OLDEST) return;
    // Where in the statement is up to Frida; that it is in it, is not.
    expect(Math.abs(column - about)).toBeLessThan(12);
    expect(error?.kind === 'error' && error.stack).toContain(`/mine.js:${line}:${column}`);
  });

  it('gives the line of the user when the error is thrown further in, as those of Java are', async () => {
    await load(`Java.available;\nScript.evaluate('/other.js', 'globalThis.f = () => { throw new Error("in") }');\n\n f();`);
    await load(`Script.evaluate('/other.js', 'setTimeout(() => { throw new Error("only there") }, 0)');`, 2);
    await until(() => messages().length === 2);
    expect(messages()).toMatchObject([
      { script: 1, text: 'Error: in', line: 4 },
      { script: 2, text: 'Error: only there', line: null, column: null },
    ]);
  });

  it('has Java for the scripts that use it, and says it is not Android', async () => {
    await load(`'use strict'; console.log(Java.available); (function () { console.log(this === undefined); })();`);
    await load(`console.log(typeof globalThis['Ja' + 'va']);`, 2);
    await until(() => messages().length === 3);
    expect(messages().map((m) => m.kind === 'log' && m.text)).toEqual(['false', 'true', 'undefined']);
  });

  it.each([
    ['var', `var Java = 7; console.log(Java);`, '7'],
    ['function', `console.log(Java()); function Java() { return 8; }`, '8'],
    ['const', `const Java = 9; console.log(Java);`, '9'],
  ])('leaves the script its own Java: %s', async (_what, source, said) => {
    await load(source);
    await until(() => messages().length === 1);
    expect(messages()).toMatchObject([{ kind: 'log', text: said }]);
  });

  it('is not held by how a script begins', async () => {
    await load(`${'/* licence */\n'.repeat(5000)}/* * ** */ // x\n'use strict'; Java; console.log(this === globalThis);`);
    await until(() => messages().length === 1);
    expect(messages()).toMatchObject([{ kind: 'log', text: 'true' }]);
  });

  it('can load a script again after giving up a reload', async () => {
    await load(`rpc.exports = { dispose() { const end = Date.now() + 1500; while (Date.now() < end); } };`);
    const abort = new AbortController();
    const given = bridge.load(session, 1, 'mine.js', `console.log('never')`, abort.signal);
    setTimeout(() => {
      abort.abort();
    }, 500);
    await expect(given).rejects.toMatchObject({ code: 'cancelled' });
    await load(`console.log('again')`);
    await until(() => messages().some((m) => m.kind === 'log' && m.text === 'again'));
    expect(messages()).toHaveLength(1);
  });

  it('does not touch the running script when the new version cannot be read', async () => {
    await load(`setInterval(() => console.log('old'), 20);`);
    await expect(load(`Java;\nlet a;\nlet a;`)).rejects.toMatchObject({ code: 'script', line: 3 });
    events = [];
    await until(() => messages().length > 1);

    await load(`setInterval(() => console.log('new'), 20);`);
    events = [];
    await until(() => messages().length > 3);
    expect(new Set(messages().map((m) => m.kind === 'log' && m.text))).toEqual(new Set(['new']));

    await bridge.unload(session, 1);
    events = [];
    await new Promise((done) => setTimeout(done, 200));
    expect(events).toEqual([]);
  });

  it.skipIf(OLDEST)('gives up a script that never ends loading, and goes on', async () => {
    const abort = new AbortController();
    const stuck = bridge.load(session, 1, 'stuck.js', `send(1); while (true) {}`, abort.signal);
    const refused = expect(stuck).rejects.toMatchObject({ code: 'cancelled' });
    await until(() => messages().length === 1);
    abort.abort();
    await refused;
    // The same number can be used again, and what is loaded then works.
    await load(`console.log('after')`);
    await until(() => messages().some((m) => m.kind === 'log' && m.text === 'after'));
  });

  it.skipIf(OLDEST).each(['unload', 'reload', 'detach'])('takes away a script stuck in a loop: %s', async (how) => {
    await load(`setTimeout(() => { send(1); while (true) {} }, 0);`);
    await until(() => messages().length === 1);
    if (how === 'unload') await bridge.unload(session, 1);
    else if (how === 'reload') await load(`console.log('new')`);
    else await bridge.detach(session);
    expect(events.filter((e) => e.kind === 'interrupted')).toHaveLength(how === 'reload' ? 1 : 0);
    expect(target.exitCode ?? target.signalCode).toBeNull();
  });

  it('says when the process ends, and that session is over', async () => {
    target.kill('SIGKILL');
    await until(() => events.some((e) => e.kind === 'detached'));
    expect(events.filter((e) => e.kind === 'detached')).toEqual([
      { kind: 'detached', session, reason: 'process-terminated', crash: null },
    ]);
    await expect(load('1')).rejects.toMatchObject({ code: 'no-session' });
  });

  it('opens a program stopped, so that a script is there from its start', async () => {
    const own = bridge.newSession();
    expect(await bridge.spawn(own, local, '/bin/true')).toBeGreaterThan(0);
    await bridge.load(own, 1, 'early', `console.log('before it starts')`);
    await until(() => messages().length === 1);
    expect(events.some((e) => e.kind === 'detached')).toBe(false);
    await bridge.resume(own);
    await until(() => events.some((e) => e.kind === 'detached' && e.session === own));
  });

  it('opens it with several scripts that use Java, whose lines do not move', async () => {
    const own = bridge.newSession();
    await bridge.spawn(own, local, '/bin/cat');
    await bridge.load(own, 1, 'a.js', `'use strict'; console.log('a ' + Java.available + (function () { return this; })());`);
    await bridge.load(own, 2, 'b.js', `Java.available; throw new Error('b')`);
    await bridge.load(own, 1, 'a.js', `Java;\nconsole.log('again')`);
    await bridge.resume(own);
    await until(() => messages().length === 4);
    expect(messages()).toMatchObject([
      { script: 1, text: 'a falseundefined' },
      { script: 2, kind: 'error', line: 1 },
      { script: 2, kind: 'error', line: 1 },
      { script: 1, text: 'again' },
    ]);
    // It has nothing to read, and may have ended by now.
    await bridge.detach(own).catch(() => undefined);
  });

  it('takes out those that use Java in order, and puts the others back', async () => {
    const own = bridge.newSession();
    await bridge.attach(own, local, target.pid ?? 0);
    const put = (n: number, java = true) =>
      bridge.load(own, n, `${String(n)}.js`, `${java ? 'Java;' : ''} console.log('in ${String(n)}')`);
    for (const n of [1, 2]) await put(n);
    await put(3, false);
    await put(4);
    expect(await put(1)).toEqual([2, 4]);
    // The last one is taken out on its own: the one that is being written is there.
    expect(await put(1)).toEqual([]);
    expect(await put(3, false)).toEqual([]);
    expect(await bridge.unload(own, 4)).toEqual([1]);
    expect(await bridge.unload(own, 3)).toEqual([]);
    expect(await bridge.unload(own, 3)).toEqual([]);
    await until(() => messages().length === 10);
    expect(messages().map((m) => (m.kind === 'log' ? m.text.slice(3) : m.kind)).join('')).toBe('1234241131');
    await bridge.detach(own);
  });

  it.skipIf(OLDEST)('says which did not come back, and leaves with one half way', async () => {
    const own = bridge.newSession();
    await bridge.attach(own, local, target.pid ?? 0);
    await bridge.load(own, 1, 'a.js', `Java;`);
    // The second time it is there, it does not end.
    const id = `/tmp/forja-${String(process.pid)}-${String(own)}`;
    await bridge.load(own, 2, 'b.js', `Java; const f = '${id}'; let was = false;
      try { File.readAllText(f); was = true; } catch { File.writeAllText(f, 'x'); }
      while (was) {}`);
    await bridge.load(own, 3, 'c.js', `Java;`);
    const abort = new AbortController();
    const reload = expect(bridge.load(own, 1, 'a.js', 'Java;', abort.signal)).rejects.toMatchObject({ code: 'cancelled' });
    await new Promise((done) => setTimeout(done, 800));
    abort.abort();
    await reload;
    rmSync(id, { force: true });
    await until(() => events.filter((e) => e.kind === 'lost').length === 2);
    expect(events.filter((e) => e.kind === 'lost')).toMatchObject([{ script: 2 }, { script: 3 }]);
    await bridge.load(own, 1, 'a.js', `Java; console.log('here')`);
    void bridge.load(own, 4, 'd.js', `Java; while (true) {}`).catch(() => undefined);
    await new Promise((done) => setTimeout(done, 300));
    await bridge.detach(own);
    expect(target.exitCode).toBeNull();
    expect(events.some((e) => e.kind === 'detached')).toBe(false);
  });

  const run = (source: string, script = 1, signal = new AbortController().signal) =>
    bridge.run(session, script, source, signal);
  const said = async (source: string, script = 1) => {
    const { kind, text } = await run(source, script);
    return `${kind} ${text}`;
  };

  it('runs in a script what is written, and what it declares stays', async () => {
    await load(`const top = 5; function twice(n) { return n * 2; }\nfunction bad() {\n  nope();\n}`);
    expect(await said('twice(top)')).toBe('number 10');
    expect(await said('let q = "a\\nb"')).toBe('undefined undefined');
    expect(await said('q')).toBe('string "a\\nb"');
    expect(await said(`{ user: 'alice', tries: 3 }`)).toBe('object { user: "alice", tries: 3 }');
    expect(await said('await Promise.resolve([1, -0, 2n, null])')).toBe('object [1, -0, 2n, null]');
    // Only what waits outside of a function is wrapped in one.
    expect(await said('async function later() { await 1; return 5; }')).toBe('undefined undefined');
    expect(await said('later()')).toBe('number 5');
    expect(await said('class A { async m() { return await (3); } }')).toBe('undefined undefined');
    expect(await said('new A().m()')).toBe('number 3');
    expect(await said('await (later())')).toBe('number 5');
    expect(await said('[await (later())]')).toBe('object [5]');
    expect(await said('const waited = await later();')).toBe('undefined undefined');
    expect(await said('waited + 1')).toBe('number 6');
    expect(await said('"await " + waited')).toBe('string "await 5"');
    expect(await said('if (await later()) 1')).toMatch(/^error SyntaxError: await has to be/);
    expect(await said('ptr(4)')).toBe('object ptr("0x4")');
    expect(await said('({ get a() { console.log("run"); return 1; } })')).toBe('object { a: [Getter] }');
    expect(await said('const loop = {}; loop.me = loop; loop')).toBe('object { me: [Circular] }');
    expect(await said('Process.mainModule')).toContain('name: "cat"');
    expect(await said('new Proxy({}, { ownKeys() { throw 1; } })')).toBe('object {…}');
    expect((await run('"x".repeat(5e6)')).text.length).toBeLessThan(200_100);
    expect((await run('Array(1e6).fill({ a: "x".repeat(1e4) })')).text.length).toBeLessThan(400_000);
    expect(messages()).toEqual([]);
    expect(await said('console.log("one"); 7')).toBe('number 7');
    expect(messages()).toMatchObject([{ script: 1, kind: 'log', text: 'one' }]);
  });

  it('says what goes wrong in what is written, without what is of Forja', async () => {
    await load(`function bad() {\n  nope();\n}`);
    expect(await said('nope()')).toBe("error ReferenceError: 'nope' is not defined");
    expect(await said('bad()')).toMatch(/^error ReferenceError: 'nope' is not defined\n {4}at bad \(\/mine\.js:2(:\d+)?\)$/);
    expect(await said('1 +')).toMatch(/^error SyntaxError: /);
    expect(await said('\n\n1 +')).toMatch(/^error SyntaxError: .*\(line 3\)$/);
    expect(await said('throw null')).toBe('error Thrown: null');
    expect(await said('Promise.reject(null)')).toBe('error Thrown: null');
    expect(await said('(() => { const e = new Error("x"); e.stack = 7; throw e; })()')).toBe('error Error: x');
  });

  it('has a place of its own for the terminal, that nothing takes away', async () => {
    expect(await said('var mine = 1; console.log("here"); Java.available', OWN_SCRIPT)).toBe('boolean false');
    expect(messages()).toMatchObject([{ script: OWN_SCRIPT, text: 'here' }]);
    await load(`Java; rpc.exports = { a() {} };`);
    await load(`Java;`, 2);
    await load(`Java;`);
    expect(await said('rpc.exports = null; mine', OWN_SCRIPT)).toBe('number 1');
    expect(await bridge.functions(session, OWN_SCRIPT)).toEqual([]);
    await load(`Java; console.log('still')`, 3);
    await until(() => messages().some((m) => m.kind === 'log' && m.text === 'still'));
    await expect(run('1', 9)).rejects.toMatchObject({ code: 'no-script' });
  });

  it('gives Java to a script that did not have it, that goes to the end of those that do', async () => {
    await load(`1;`);
    await load(`Java;`, 2);
    expect(await said('typeof Java.use')).toBe('string "function"');
    expect(await bridge.unload(session, 2)).toEqual([1]);
    expect(await said('typeof globalThis["Ja" + "va"]')).toBe('string "undefined"');
  });

  it('calls what a script exports, whatever its name, and says what it has now', async () => {
    await load(`rpc.exports = { ping: (a, b) => ({ a, b }), snake_case: () => Promise.resolve(1), bad() { throw new Error('no'); } };`);
    expect(await bridge.functions(session, 1)).toEqual(['ping', 'snake_case', 'bad']);
    const { signal } = new AbortController();
    const call = (name: string, ...args: unknown[]) => bridge.call(session, 1, name, args, signal);
    expect(await call('ping', 'alice', [1])).toEqual({ kind: 'object', text: '{ a: "alice", b: [1] }', cut: false });
    expect(await call('snake_case')).toMatchObject({ text: '1' });
    expect((await call('bad')).text).toMatch(/^Error: no\n {4}at bad \(\/mine\.js:1/);
    expect(await call('$forja', 'run', '1')).toMatchObject({ kind: 'error' });
    expect(await call('toString')).toMatchObject({ kind: 'error' });
    await run('rpc.exports = Object.freeze({ other: () => 2 })');
    expect(await bridge.functions(session, 1)).toEqual(['other']);
    expect(await call('other')).toMatchObject({ text: '2' });
  });

  it('calls the functions of a package of frida-compile, that it cannot get into', async () => {
    const code = `rpc.exports = { sum: (a, b) => ({ sum: a + b }), dump_keys: () => 1, tryPin: () => 2, bad() { throw new Error('no'); } };\n`;
    await load(`📦\n${String(code.length)} /mine.js\n✄\n${code}`);
    expect(await bridge.functions(session, 1)).toEqual(['sum', 'dump_keys', 'tryPin', 'bad']);
    const { signal } = new AbortController();
    expect(await bridge.call(session, 1, 'sum', [1, 2], signal)).toMatchObject({ text: '{"sum": 3}' });
    expect(await bridge.call(session, 1, 'dump_keys', [], signal)).toMatchObject({ text: '1' });
    expect(await bridge.call(session, 1, 'tryPin', [], signal)).toMatchObject({ text: '2' });
    await expect(bridge.call(session, 1, 'bad', [], signal)).rejects.toThrow('no');
    await expect(run('1')).rejects.toMatchObject({ code: 'package' });
    expect(await bridge.names(session, 1, [], 'P')).toEqual([]);
  });

  it('completes names, and calls nothing', async () => {
    await load(`const deep = { a: { b: { count: 1, run() { console.log('called'); } } } };`);
    expect(await bridge.names(session, 1, ['Process'], 'enumerateM')).toEqual(['enumerateMallocRanges', 'enumerateModules']);
    expect(await bridge.names(session, 1, ['deep', 'a', 'b'], '')).toEqual(['count', 'run']);
    expect(await bridge.names(session, 1, [], 'Proc')).toEqual(['Process']);
    expect(await bridge.names(session, 1, ['deep.a.b.run()'], '')).toEqual([]);
    expect(await bridge.names(session, 1, ['nothing', 'x'], '')).toEqual([]);
    expect(messages()).toEqual([]);
  });

  it('sends a message to who waits for one', async () => {
    await load(`recv('go', (m) => { console.log(m.n); });`);
    await bridge.post(session, 1, { type: 'go', n: 7 });
    await until(() => messages().length === 1);
    expect(messages()).toMatchObject([{ text: '7' }]);
  });

  it('gives up what does not answer, and the script goes on', async () => {
    await load(`let n = 1; rpc.exports = { never: () => new Promise(() => undefined) };`);
    const abort = new AbortController();
    setTimeout(() => { abort.abort(); }, 200);
    await expect(bridge.call(session, 1, 'never', [], abort.signal)).rejects.toMatchObject({ code: 'cancelled' });
    expect(await said('n')).toBe('number 1');
    expect(events.filter((e) => e.kind === 'interrupted')).toEqual([]);
  });

  it.skipIf(OLDEST).each([1, OWN_SCRIPT])('cuts what is in a loop when it is given up: %s', async (script) => {
    await load(`1;`);
    await run('var n = 1', script);
    const abort = new AbortController();
    setTimeout(() => { abort.abort(); }, 200);
    await expect(run('while (true) {}', script, abort.signal)).rejects.toMatchObject({ code: 'cancelled' });
    await until(() => events.some((e) => e.kind === 'interrupted' && e.script === script));
    expect(await said('n', script)).toBe('number 1');
  });

  it('gives the right column of what the terminal defines in its place', async () => {
    await run(`function g() { throw new Error('q'); }`, OWN_SCRIPT);
    expect(await said('g()', OWN_SCRIPT)).toMatch(OLDEST ? /terminal\.js:1\)$/ : /terminal\.js:1:(2\d|3\d)\)$/);
  });

  it.skipIf(OLDEST)('loads a script while the terminal is in a loop, that is cut', async () => {
    await load(`setInterval(() => console.log('old'), 20);`);
    const looping = said('while (true) {}', OWN_SCRIPT);
    await new Promise((done) => setTimeout(done, 100));
    await load(`console.log('new');`);
    expect(await looping).toBe('error InternalError: interrupted');
    expect(events).toContainEqual({ kind: 'interrupted', session, script: OWN_SCRIPT });
    expect(await said('1', OWN_SCRIPT)).toBe('number 1');
  });

  it.skipIf(OLDEST)('refuses to get into a package that is busy, and leaves it be', async () => {
    const code = `setTimeout(() => { const end = Date.now() + 1500; while (Date.now() < end); console.log('done'); }, 50);\n`;
    await load(`📦\n${String(code.length)} /mine.js\n✄\n${code}`);
    await new Promise((done) => setTimeout(done, 200));
    await expect(run('1')).rejects.toMatchObject({ code: 'package' });
    await until(() => messages().length === 1);
    expect(events.some((e) => e.kind === 'interrupted')).toBe(false);
  });

  it.skipIf(OLDEST)('leaves an app whose terminal is in a loop', async () => {
    void run('while (true) {}', OWN_SCRIPT).catch(() => undefined);
    await new Promise((done) => setTimeout(done, 200));
    await bridge.detach(session);
    expect(target.exitCode ?? target.signalCode).toBeNull();
  });

  it('says what does not exist', async () => {
    const other = bridge.newSession();
    await expect(bridge.attach(other, local, 2 ** 30)).rejects.toMatchObject({ code: 'process-not-found' });
    await expect(bridge.spawn(other, local, '/nowhere')).rejects.toMatchObject({ code: 'app-not-found' });
    await expect(bridge.load(other, 1, 'x', '1')).rejects.toMatchObject({ code: 'no-session' });
  });

  it('survives what a hostile script sends (RNF-18)', async () => {
    await load(`
      send(['frida:rpc', 1]); send(['frida:rpc', {}, 'ok', null]); send('\\ud800\\u0000\\u202e');
      let deep = []; for (let i = 0; i < 20000; i++) deep = [deep]; send(deep);
      send({ type: 'log', level: 'x', __proto__: null });
      send('x'.repeat(3e6)); console.log('y'.repeat(3e6)); send(null, new ArrayBuffer(3e6));
      const e = new Error('z'.repeat(3e6)); e.stack = 7; setTimeout(() => { throw e; }, 0);
      setTimeout(() => console.log('alive'), 50);`);
    await until(() => messages().some((m) => m.kind === 'log' && m.text === 'alive'));
    const all = messages();
    expect(all.filter((m) => m.cut)).toHaveLength(3);
    for (const m of all) expect((m.kind === 'send' ? m.json : m.text).length).toBeLessThanOrEqual(1_000_000);
    const binary = all.find((m) => m.kind === 'send' && m.dataSize === 3_000_000);
    expect(binary?.kind === 'send' && Buffer.from(binary.data ?? '', 'base64').length).toBe(65_536);
    expect(bridge.status.state).toBe('ready');
  });

  it('drops what comes too fast, says how much, and still answers', async () => {
    const total = 40_000; // 80 MB: more than what waits in the bridge
    await load(
      `setTimeout(() => { for (let i = 0; i < ${total}; i++) console.log('x'.repeat(2000)); console.log('end'); }, 50);`,
    );
    // Forja does not read for a while, as with a window that is busy.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3_000);
    expect(await bridge.devices()).toHaveLength(1);
    const dropped = () => events.reduce((sum, e) => sum + (e.kind === 'dropped' ? e.count : 0), 0);
    await expect
      .poll(() => messages().length + dropped(), { timeout: 15_000, interval: 100 })
      .toBe(total + 1);
    expect(dropped()).toBeGreaterThan(0);
  }, 30_000);

  it('leaves an app that says more than fits in memory', async () => {
    const own = new FridaBridge(() => ({
      command: real?.command ?? '',
      args: [LOCAL, ...(real?.args ?? [])],
      env: { ...process.env, FORJA_TEST_MAX_MEMORY: String(200 * 1024 * 1024) },
    }));
    const ends: FridaEvent[] = [];
    own.onEvent((event) => {
      if (event.kind === 'detached') ends.push(event);
    });
    try {
      await own.start();
      const flooded = own.newSession();
      await own.attach(flooded, local, target.pid ?? 0);
      // They come faster than this bridge takes them: see local-bridge.py.
      await own.load(flooded, 1, 'x.js', `setInterval(() => { for (let i = 0; i < 20000; i++) send('x'); }, 0);`);
      await expect.poll(() => ends, { timeout: 40_000 }).toMatchObject([{ session: flooded, reason: 'flooded' }]);
      // Another process takes its place: this one still has all that was said.
      await expect.poll(() => own.status.state, { timeout: 10_000 }).not.toBe('ready');
      await expect.poll(() => own.status.state, { timeout: 10_000 }).toBe('ready');
      expect(target.exitCode).toBeNull();
      const again = own.newSession();
      await own.attach(again, local, target.pid ?? 0);
      await own.load(again, 1, 'x.js', `send('x');`);
      await new Promise((resolve) => setTimeout(resolve, 2_500));
      expect(ends).toHaveLength(1);
    } finally {
      await own.stop();
    }
  }, 60_000);

  it('makes room when the app that filled its memory is left before it is noticed', async () => {
    // Any memory is too much for this one.
    const own = new FridaBridge(() => ({
      command: real?.command ?? '',
      args: [LOCAL, ...(real?.args ?? [])],
      env: { ...process.env, FORJA_TEST_MAX_MEMORY: '1' },
    }));
    const ends: FridaEvent[] = [];
    const states: string[] = [];
    own.onEvent((event) => {
      if (event.kind === 'detached') ends.push(event);
    });
    own.onStatus((status) => states.push(status.state));
    try {
      await own.start();
      states.length = 0;
      const left = own.newSession();
      await own.attach(left, local, target.pid ?? 0);
      await own.detach(left).catch(() => undefined);
      await expect.poll(() => states, { timeout: 10_000 }).toContain('ready');
      expect(states[0]).toBe('stopped');
      expect(ends).toEqual([]);
      expect(target.exitCode).toBeNull();
    } finally {
      await own.stop();
    }
  }, 30_000);

  it('does not take the place of an error from what the app says in it', async () => {
    await load(`Java.available;\n\n  setTimeout(() => { throw new Error('(/mine.js:7:7)\\n    at x (/mine.js:9:9)'); }, 0);`);
    await until(() => messages().some((m) => m.kind === 'error'));
    expect(messages().find((m) => m.kind === 'error')).toMatchObject({ line: 3 });
  });

  it('is not held by an error with a very long stack', async () => {
    await load(`setTimeout(() => { const e = new Error('x'); e.stack = '\\n'.repeat(400000); throw e; }, 0);`);
    await until(() => messages().some((m) => m.kind === 'error'));
    expect(await bridge.devices()).toHaveLength(1);
  }, 10_000);

  /**
   * Opens an app with a script that does not stop talking, and closes the two ends of the pipes at
   * once: as the system leaves the bridge when Forja is killed. Gives the app's number.
   */
  async function dieIn(app: string, env: NodeJS.ProcessEnv, inIt: () => void = () => undefined): Promise<number> {
    const run = spawn(real?.command ?? '', [LOCAL, ...(real?.args ?? [])], {
      stdio: ['pipe', 'pipe', 'ignore'],
      env: { ...process.env, ...env },
    });
    try {
      const ask = (id: number, method: string, params: object) =>
        run.stdin.write(`${JSON.stringify({ id, method, params })}\n`);
      let said = '';
      run.stdout.on('data', (chunk: Buffer) => (said += chunk.toString()));
      ask(1, 'spawn', { session: 1, device: local, app });
      await until(() => said.includes('"pid"'));
      ask(2, 'load', { session: 1, script: 1, name: 'x', source: `setInterval(() => console.log('x'), 1)` });
      await until(() => said.includes('"event":"message"'));
      inIt();
      const exited = once(run, 'exit');
      run.stdin.destroy();
      run.stdout.destroy();
      await exited;
      return Number(/"pid":(\d+)/.exec(said)?.[1]);
    } finally {
      run.kill('SIGKILL');
    }
  }

  it('leaves the apps when Forja dies, also with a script that does not stop talking', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'forja-app-'));
    const [code, beat] = [join(dir, 'app.cjs'), join(dir, 'beat')];
    // It ends by itself in any case: nothing stays behind a test that is cut.
    writeFileSync(
      code,
      `const { renameSync, writeFileSync } = require('node:fs');
      const beat = ${JSON.stringify(beat)};
      let n = 0;
      setInterval(() => { writeFileSync(beat + '~', String(++n)); renameSync(beat + '~', beat); }, 20);
      setTimeout(() => process.exit(), 20_000);`,
    );
    const beats = () => (existsSync(beat) ? Number(readFileSync(beat, 'utf8')) : 0);
    let pid = 0;
    try {
      pid = await dieIn(process.execPath, { NODE_OPTIONS: `--require ${code}` }, () => {
        expect(beats()).toBe(0);
      });
      // Paused no more, and it goes on without Forja.
      const then = beats();
      await until(() => beats() > then + 5);
    } finally {
      if (pid > 0 && existsSync(`/proc/${pid}`)) process.kill(pid, 'SIGKILL');
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

  it('leaves an app that ends at once when Forja dies', async () => {
    const pid = await dieIn('/bin/true', {});
    await until(() => !existsSync(`/proc/${pid}`));
  }, 30_000);

  it('leaves no program half open when it is given up', async () => {
    const before = new Set((await bridge.processes(local)).filter((p) => p.name === 'cat').map((p) => p.pid));
    let asked = 0;
    for (const wait of [0, 1, 2, 4, 8, 12, 16, 24]) {
      const abort = new AbortController();
      const opened = bridge.spawn(bridge.newSession(), local, '/bin/cat', abort.signal).then(
        () => true,
        () => false,
      );
      await new Promise((done) => setTimeout(done, wait));
      abort.abort();
      // Open before it was given up: it is there because it was asked for.
      if (await opened) asked++;
    }
    const left = async () =>
      (await bridge.processes(local)).filter((p) => p.name === 'cat' && !before.has(p.pid)).length;
    await expect.poll(left, { timeout: 4_000 }).toBe(asked);
  });

  it('opens an app again at once after giving it up', async () => {
    const before = new Set((await bridge.processes(local)).filter((p) => p.name === 'cat').map((p) => p.pid));
    for (const wait of [0, 2, 8]) {
      const abort = new AbortController();
      const first = bridge.spawn(bridge.newSession(), local, '/bin/cat', abort.signal).catch(() => null);
      await new Promise((done) => setTimeout(done, wait));
      abort.abort();
      const again = bridge.newSession();
      const pid = await bridge.spawn(again, local, '/bin/cat');
      const asked = await first;
      if (asked !== null) {
        for (const open of [asked, pid]) process.kill(open, 'SIGKILL');
        continue;
      }
      const left = async () =>
        (await bridge.processes(local)).flatMap((p) => (p.name === 'cat' && !before.has(p.pid) ? [p.pid] : []));
      await expect.poll(left, { timeout: 4_000 }).toEqual([pid]);
      process.kill(pid, 'SIGKILL');
    }
  }, 20_000);

  // The first Frida 17 crashes an app that is being joined while another is closed: about one in
  // eighty, so it is asked many times there, for as long as a slow machine can give.
  it('closes the one given up before it joins the next', async () => {
    const end = Date.now() + 15_000;
    for (let round = 0; round < (OLDEST ? 240 : 10) && Date.now() < end; round++) {
      const abort = new AbortController();
      const first = bridge.spawn(bridge.newSession(), local, '/bin/cat', abort.signal).catch(() => null);
      await new Promise((done) => setTimeout(done, (round % 2) * 2));
      abort.abort();
      const pid = await bridge.spawn(bridge.newSession(), local, '/bin/cat');
      const asked = await first;
      for (const open of asked === null ? [pid] : [asked, pid]) process.kill(open, 'SIGKILL');
    }
  }, 60_000);

  it('ends with Forja, and leaves the process as it was', async () => {
    const own = new FridaBridge(() => ({
      command: real?.command ?? '',
      args: [LOCAL, ...(real?.args ?? [])],
      env: process.env,
    }));
    await own.start();
    await own.attach(own.newSession(), local, target.pid ?? 0);
    await own.stop();
    expect(own.status).toEqual({ state: 'stopped' });
    expect(target.exitCode).toBeNull();
  });
});
