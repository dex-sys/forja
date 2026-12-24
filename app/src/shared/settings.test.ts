import { describe, expect, it } from 'vitest';
import { codeLineHeight, DEFAULT_SETTINGS, parseSettings } from './settings';

const chosen = { code: { size: 20, spacing: 'relaxed', ligatures: true }, memoryGb: 6 };

describe('the settings (S3-07)', () => {
  it('takes what it knows, and nothing else', () => {
    expect(parseSettings({ version: 1, ...chosen, other: 1 })).toEqual(chosen);
    expect(parseSettings({})).toEqual(DEFAULT_SETTINGS);
  });

  it.each([null, [], [chosen], 'text', 7])('is the defaults for %j', (value) => {
    expect(parseSettings(value)).toEqual(DEFAULT_SETTINGS);
  });

  it.each(['14px', JSON.parse('1e999'), 10, 25, 14.5, null, [14], {}])(
    'drops the size %j alone',
    (size) => {
      expect(parseSettings({ ...chosen, code: { ...chosen.code, size } })).toEqual({
        ...chosen,
        code: { ...chosen.code, size: 14 },
      });
    },
  );

  it('drops a spacing, a switch or a memory that is not one', () => {
    for (const spacing of ['toString', '__proto__', 1]) {
      expect(parseSettings({ code: { spacing } }).code.spacing).toBe('normal');
    }
    expect(parseSettings({ code: { ligatures: 'yes' } }).code.ligatures).toBe(false);
    for (const memoryGb of [3, 1024, '4', -1]) {
      expect(parseSettings({ memoryGb }).memoryGb).toBeNull();
    }
  });

  it('takes nothing from the prototype a file names', () => {
    const value: unknown = JSON.parse('{"__proto__":{"memoryGb":8,"code":{"size":20}}}');
    expect(parseSettings(value)).toEqual(DEFAULT_SETTINGS);
    expect(({} as Record<string, unknown>).memoryGb).toBeUndefined();
  });

  it('refuses what the window should not send', () => {
    expect(parseSettings(chosen, true)).toEqual(chosen);
    expect(() => parseSettings({ ...chosen, memoryGb: 3 }, true)).toThrow('memoryGb');
    expect(() => parseSettings({ memoryGb: null }, true)).toThrow('size');
  });

  it('draws the lines of the design by default, in whole pixels', () => {
    expect(codeLineHeight(DEFAULT_SETTINGS.code)).toBe(22);
    expect(codeLineHeight({ size: 13, spacing: 'compact', ligatures: false })).toBe(18);
    expect(codeLineHeight({ size: 24, spacing: 'relaxed', ligatures: false })).toBe(43);
  });
});
