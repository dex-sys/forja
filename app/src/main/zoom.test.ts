import { describe, expect, it } from 'vitest';
import { nextZoomFactor, zoomCommand, ZOOM_STEPS, type KeyInput, parseZoomArgs, windowState } from './zoom';

const key = (k: string, extra: Partial<KeyInput> = {}): KeyInput => ({
  type: 'keyDown',
  key: k,
  code: '',
  control: true,
  meta: false,
  alt: false,
  ...extra,
});

describe('zoom shortcuts', () => {
  it('recognises Ctrl with =, +, - and 0, also on the keypad', () => {
    expect(zoomCommand(key('='))).toBe('in');
    expect(zoomCommand(key('+'))).toBe('in');
    expect(zoomCommand(key('-'))).toBe('out');
    expect(zoomCommand(key('0'))).toBe('reset');
    expect(zoomCommand(key('Add', { code: 'NumpadAdd' }))).toBe('in');
    expect(zoomCommand(key('Subtract', { code: 'NumpadSubtract' }))).toBe('out');
    expect(zoomCommand(key('Insert', { code: 'Numpad0' }))).toBe('reset');
  });

  it('ignores other keys, key releases, Alt and no modifier', () => {
    expect(zoomCommand(key('o'))).toBeNull();
    expect(zoomCommand(key('=', { type: 'keyUp' }))).toBeNull();
    expect(zoomCommand(key('=', { alt: true }))).toBeNull();
    expect(zoomCommand(key('=', { control: false }))).toBeNull();
  });
});

describe('zoom factor', () => {
  it('walks the steps and stays between 80 % and 200 %', () => {
    let factor = 1;
    for (const expected of [1.1, 1.25, 1.5, 1.75, 2, 2]) {
      factor = nextZoomFactor(factor, 'in');
      expect(factor).toBe(expected);
    }
    for (const expected of [1.75, 1.5, 1.25, 1.1, 1, 0.9, 0.8, 0.8]) {
      factor = nextZoomFactor(factor, 'out');
      expect(factor).toBe(expected);
    }
    expect(nextZoomFactor(1.75, 'reset')).toBe(1);
  });

  it('returns to the steps from a factor outside them', () => {
    expect(nextZoomFactor(1.05, 'in')).toBe(1.1);
    expect(nextZoomFactor(1.05, 'out')).toBe(1);
    expect(nextZoomFactor(3, 'out')).toBe(2);
    expect(nextZoomFactor(0.5, 'in')).toBe(0.8);
    expect(ZOOM_STEPS[0]).toBe(0.8);
    expect(ZOOM_STEPS.at(-1)).toBe(2);
  });
});

describe('the menu bar\'s zoom (S2-23)', () => {
  it('takes one of the three commands, and nothing else', () => {
    expect(parseZoomArgs(['in'])).toEqual(['in']);
    expect(parseZoomArgs(['reset'])).toEqual(['reset']);
    for (const args of [[], ['max'], [2], ['in', 'out']]) {
      expect(() => parseZoomArgs(args)).toThrow();
    }
  });

  it('says when there is no further step either way', () => {
    expect(windowState(1, false)).toEqual({ fullScreen: false, canZoomIn: true, canZoomOut: true });
    expect(windowState(2, true)).toEqual({ fullScreen: true, canZoomIn: false, canZoomOut: true });
    expect(windowState(0.8, false).canZoomOut).toBe(false);
  });
});
