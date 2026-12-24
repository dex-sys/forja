import { describe, expect, it } from 'vitest';
import { MAX_SHOWN, shownText, written } from './code-marks';

describe('a note on its line', () => {
  it('shows its first line', () => {
    expect(shownText('checks the signature')).toBe('checks the signature');
    expect(shownText('one\ntwo')).toBe('one…');
  });

  it(`is cut at ${String(MAX_SHOWN)} characters, never in the middle of one`, () => {
    expect(shownText('a'.repeat(MAX_SHOWN))).toBe('a'.repeat(MAX_SHOWN));
    expect(shownText('a'.repeat(MAX_SHOWN + 1))).toBe(`${'a'.repeat(MAX_SHOWN)}…`);
    expect(shownText('😀'.repeat(300))).toBe(`${'😀'.repeat(MAX_SHOWN)}…`);
  });

  it('writes by its code what cannot be seen or reorders the line', () => {
    expect(written('a\u202Eb\u200Bc\u0007\td é')).toBe('aU+202EbU+200BcU+0007\td é');
    expect(shownText('<img src=x onerror=alert(1)>')).toBe('<img src=x onerror=alert(1)>');
  });
});
