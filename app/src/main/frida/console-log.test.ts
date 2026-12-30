import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { ConsoleLog, saidBy, SHOWN_CHARS, type Said } from './console-log';

const said = (text: string): Said => ({ level: 'info', script: null, text, line: null, column: null });
const texts = (log: ConsoleLog) => log.take().lines.map((l) => l.text);
const from = { session: 1, script: 1, cut: false };

setFlagsFromString('--expose-gc');
const collect = runInNewContext('gc') as () => void;

describe('ConsoleLog', () => {
  it('tells the window once, until it has taken it all', () => {
    const ready = vi.fn();
    const log = new ConsoleLog(ready, () => 5);
    for (let i = 0; i < 1500; i++) log.add(said(String(i)));
    expect(ready).toHaveBeenCalledTimes(1);
    const first = log.take();
    expect(first).toMatchObject({ more: true, lost: 0 });
    expect(first.lines).toHaveLength(1000);
    expect(first.lines[0]).toMatchObject({ text: '0', at: 5, more: 0 });
    log.add(said('meanwhile'));
    expect(ready).toHaveBeenCalledTimes(1);
    const second = log.take();
    expect(second.more).toBe(false);
    expect(second.lines.at(-1)?.text).toBe('meanwhile');
    log.add(said('later'));
    expect(ready).toHaveBeenCalledTimes(2);
    expect(texts(log)).toEqual(['later']);
  });

  it('keeps so many, and says how many went before they were taken', () => {
    const log = new ConsoleLog(() => undefined, () => 0, { lines: 3, chars: 1000 });
    for (const t of ['a', 'b']) log.add(said(t));
    log.take();
    for (let i = 0; i < 5000; i++) log.add(said(String(i)));
    expect(log.take()).toMatchObject({ lost: 4997, more: false });
    log.add(said('z'));
    expect(log.take()).toMatchObject({ lost: 0, lines: [{ text: 'z' }] });
    expect([...log.saved()].map((l) => (JSON.parse(l) as { text: string }).text)).toEqual(['4998', '4999', 'z']);
  });

  it('keeps so many characters, but always the last line', () => {
    const log = new ConsoleLog(() => undefined, () => 0, { lines: 100, chars: 10 });
    log.add(said('12345'));
    log.add(said('67890'));
    log.add(said('1'));
    expect(log.take()).toMatchObject({ lost: 1, lines: [{ text: '67890' }, { text: '1' }] });
    log.add(said('x'.repeat(50)));
    expect([...log.saved()]).toHaveLength(1);
  });

  it('lets go of the memory of what it does not keep', async () => {
    const log = new ConsoleLog(() => undefined, () => 0, { lines: 1000, chars: 10 });
    const gone: WeakRef<object>[] = [];
    for (let i = 0; i < 50; i++) {
      const script = { id: String(i), file: 'a.js' };
      gone.push(new WeakRef(script));
      log.add({ script, level: 'info', text: 'x'.repeat(10), line: null, column: null });
    }
    await vi.waitFor(() => {
      collect();
      expect(gone.filter((ref) => ref.deref() !== undefined).length).toBeLessThan(3);
    });
    expect([...log.saved()]).toHaveLength(1);
  });

  it('gives the window a long line cut, and saves it whole', () => {
    const log = new ConsoleLog(() => undefined, () => Date.UTC(2026, 0, 2));
    const script = { id: 'i', file: 'a.js' };
    log.add({ level: 'error', script, text: 'x'.repeat(SHOWN_CHARS + 7), line: 3, column: 2 });
    const [line] = log.take().lines;
    expect(line?.text).toHaveLength(SHOWN_CHARS);
    expect(line?.more).toBe(7);
    const [saved = ''] = [...log.saved()];
    expect(saved.endsWith('}\n')).toBe(true);
    expect(JSON.parse(saved)).toEqual({
      time: '2026-01-02T00:00:00.000Z',
      level: 'error',
      script: 'a.js',
      text: 'x'.repeat(SHOWN_CHARS + 7),
      line: 3,
      column: 2,
    });
  });

  it('gives few of the long ones at once', () => {
    const log = new ConsoleLog(() => undefined);
    for (let i = 0; i < 100; i++) log.add(said('x'.repeat(1_000_000 / 10)));
    expect(log.take()).toMatchObject({ more: true });
    expect(log.take().lines.length).toBeLessThan(40);
  });

  it('forgets it all, also what was on its way', () => {
    const ready = vi.fn();
    const log = new ConsoleLog(ready);
    log.add(said('a'));
    log.clear();
    expect(log.empty).toBe(true);
    expect(log.take()).toEqual({ lines: [], lost: 0, more: false });
    log.add(said('b'));
    expect(ready).toHaveBeenCalledTimes(2);
  });
});

describe('saidBy', () => {
  const text = (message: Parameters<typeof saidBy>[0]) => saidBy(message, null).text;
  it('shows what a script sends as it is, and the start of its bytes', () => {
    const send = { ...from, kind: 'send', json: '{"a":1}', data: null, dataSize: 0 } as const;
    expect(text(send)).toBe('{"a":1}');
    expect(text({ ...send, cut: true })).toBe('{"a":1}…');
    const data = Buffer.from([1, 2, 255]).toString('base64');
    expect(text({ ...send, data, dataSize: 3 })).toBe('{"a":1} [3 bytes: 01 02 ff]');
    expect(text({ ...send, json: 'null', data: '', dataSize: 0 })).toBe('[0 bytes]');
    const long = Buffer.alloc(100, 1).toString('base64');
    expect(text({ ...send, json: '', data: long, dataSize: 2000 })).toMatch(/^\[2,000 bytes: (01 ){32}…\]$/);
  });
  it('says what went wrong once, with where', () => {
    const error = { ...from, kind: 'error', text: 'Error: x', line: 3, column: 5 } as const;
    expect(saidBy({ ...error, stack: 'Error: x\n    at f' }, null)).toMatchObject({
      level: 'error',
      text: 'Error: x\n    at f',
      line: 3,
      column: 5,
    });
    expect(text({ ...error, stack: '' })).toBe('Error: x');
    expect(text({ ...error, stack: 'at g' })).toBe('Error: x\nat g');
  });
});
