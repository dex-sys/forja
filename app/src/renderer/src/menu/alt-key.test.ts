import { describe, expect, it } from 'vitest';
import { altKey, type AltEvent } from './alt-key';

interface Mods { code?: string; ctrlKey?: boolean; shiftKey?: boolean; repeat?: boolean }
const key = (type: 'keydown' | 'keyup', name: string, mods: Mods = {}): AltEvent => ({
  type,
  key: name,
  code: name === 'Alt' ? 'AltLeft' : name,
  ctrlKey: false,
  shiftKey: false,
  metaKey: false,
  repeat: false,
  ...mods,
});

/** How many times the events open the bar. */
function fires(...events: AltEvent[]): number {
  let armed = false;
  let count = 0;
  for (const e of events) {
    const next = altKey(armed, e);
    armed = next.armed;
    if (next.fire) count++;
  }
  return count;
}

const down = key('keydown', 'Alt');
const up = key('keyup', 'Alt');

describe('Alt alone', () => {
  it('fires when pressed and released, held or not', () => {
    expect(fires(down, up)).toBe(1);
    expect(fires(down, key('keydown', 'Alt', { repeat: true }), up)).toBe(1);
  });

  it('does not fire for Alt with another key', () => {
    expect(fires(down, key('keydown', 'c'), key('keyup', 'c'), up)).toBe(0);
    expect(fires(down, key('keydown', 'ArrowLeft'), up)).toBe(0);
    expect(fires(key('keydown', 'Shift'), key('keydown', 'Alt', { shiftKey: true }), up)).toBe(0);
  });

  it('does not fire for AltGr, however the keyboard sends it', () => {
    expect(fires(key('keydown', 'AltGraph'), key('keyup', 'AltGraph'))).toBe(0);
    const right = { code: 'AltRight' };
    expect(fires(key('keydown', 'Alt', right), key('keyup', 'Alt', right))).toBe(0);
    const ctrl = { ctrlKey: true };
    expect(fires(key('keydown', 'Control'), key('keydown', 'Alt', ctrl), up)).toBe(0);
  });

  it('does not fire after a click, the wheel or the window losing the focus', () => {
    expect(fires(down, { type: 'other' }, up)).toBe(0);
  });

  it('does not fire for a release whose press was elsewhere', () => {
    expect(fires(up)).toBe(0);
  });
});
