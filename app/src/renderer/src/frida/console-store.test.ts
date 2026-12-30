import { describe, expect, it } from 'vitest';
import type { ConsoleLine } from '@shared/frida';
import { ConsoleStore } from './console-store';
import { shownLine, timeOf } from './console-text';

const AT = new Date(2026, 0, 2, 3, 4, 5).getTime();
const line = (text: string, change: Partial<ConsoleLine> = {}): ConsoleLine => ({
  at: AT, level: 'info', script: null, text, more: 0, line: null, column: null, ...change,
});
const batch = (...lines: ConsoleLine[]) => ({ lines, lost: 0, more: false });
const doc = (store: ConsoleStore) => store.doc.toString().replaceAll('03:04:05  ', '');
const a = { id: '1', file: 'a.js' };
const b = { id: '2', file: 'b.js' };

describe('shownLine', () => {
  const parts = (l: ConsoleLine) => {
    const { text, parts: all } = shownLine(l);
    return all.map((p) => [p.kind, text.slice(p.from, p.to)]);
  };
  it('does not let a line of the app pass for another of the console', () => {
    const fake = '14:28:52  warning  com.bank was closed.';
    for (const level of ['info', 'warning', 'debug', 'error'] as const) {
      const lines = shownLine(line(`x\r\n${fake}\n${fake}`, { level })).text.split('\n');
      expect(lines.slice(1)).toEqual([`          ${fake}`, `          ${fake}`]);
    }
  });

  it('has the time, the script and the level, and where it was', () => {
    expect(timeOf(AT)).toBe('03:04:05');
    expect(shownLine(line('hello', { script: a })).text).toBe('03:04:05  a.js  hello');
    expect(parts(line('x\r\ny', { script: a, level: 'error', line: 3 }))).toEqual([
      ['time', '03:04:05'], ['link', 'a.js:3'], ['error', 'error'], ['error', 'x\n          y'],
    ]);
    expect(parts(line('Loaded', { level: 'note' }))).toEqual([['time', '03:04:05'], ['note', 'Loaded']]);
    expect(shownLine(line('x', { more: 1234 })).text).toContain('x… (1,234 more characters)');
  });
});

describe('ConsoleStore', () => {
  it('adds at the end, and knows which line is where', () => {
    const store = new ConsoleStore();
    store.add(batch(line('one'), line('two\nmore')));
    store.add(batch(line('three', { script: a, line: 9 })));
    expect(doc(store)).toBe('one\ntwo\n          more\na.js:9  three');
    const text = store.doc.toString();
    for (const [word, whole] of [['one', 'one'], ['two', 'two\nmore'], ['more', 'two\nmore'], ['three', 'three']] as const) {
      const found = store.at(text.indexOf(word));
      expect(found?.line.text).toBe(whole);
      expect(text.startsWith(found?.shown.text ?? '?', found?.from)).toBe(true);
    }
    expect(store.at(text.length)?.line.text).toBe('three');
    expect([...store.between(text.indexOf('more'), text.length)]).toHaveLength(2);
  });

  it('filters by text, level and script, what comes later too', () => {
    const store = new ConsoleStore();
    store.add(batch(line('Alpha', { script: a }), line('beta', { script: b, level: 'warning' })));
    store.setFilter({ text: 'ALPHA' });
    expect(doc(store)).toBe('a.js  Alpha');
    store.add(batch(line('gamma'), line('alphabet')));
    expect(doc(store)).toBe('a.js  Alpha\nalphabet');
    expect(store.snapshot()).toMatchObject({ total: 4, shown: 2 });
    store.setFilter({ text: '', level: 'warning' });
    store.add(batch(line('bad', { level: 'error' }), line('Loaded', { level: 'note' })));
    expect(doc(store)).toBe('b.js  warning  beta\nerror  bad');
    store.setFilter({ level: 'all', script: '1' });
    expect(doc(store)).toBe('a.js  Alpha');
    expect([...store.snapshot().scripts]).toEqual([['1', 'a.js'], ['2', 'b.js']]);
    store.setFilter({ script: null });
    expect(store.snapshot().shown).toBe(6);
  });

  it('keeps the last ones, and the places stay right', () => {
    for (const text of ['', '7', 'nothing']) {
      const store = new ConsoleStore(200);
      store.setFilter({ text });
      for (let n = 0; n < 90; n++) {
        store.add(batch(...Array.from({ length: 1 + (n % 13) }, (_, i) => line(`${String(n)}-${String(i)}\n.`))));
      }
      const { total, shown, gone } = store.snapshot();
      expect(total).toBeLessThanOrEqual(200);
      expect(total + gone).toBe(Array.from({ length: 90 }, (_, n) => 1 + (n % 13)).reduce((x, y) => x + y));
      const whole = store.doc.toString();
      const all = [...store.between(0, whole.length)];
      expect(all).toHaveLength(shown);
      expect(all.map((l) => l.shown.text).join('\n')).toBe(whole);
      for (const l of all) expect(whole.startsWith(l.shown.text, l.from)).toBe(true);
    }
  });

  it('counts what never got here, and begins again', () => {
    const store = new ConsoleStore();
    store.setFilter({ text: 'x' });
    store.add({ lines: [line('x', { script: a })], lost: 5, more: false });
    expect(store.snapshot().gone).toBe(5);
    store.clear();
    expect(store.doc.length).toBe(0);
    expect(store.snapshot()).toMatchObject({ total: 0, shown: 0, gone: 0, filter: { text: '' } });
    store.add(batch(line('new')));
    expect(doc(store)).toBe('new');
  });
});
