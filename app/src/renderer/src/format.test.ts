import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  formatCount,
  formatElapsed,
  formatWhen,
  packageName,
  qualifiedName,
} from './format';

describe('formatting', () => {
  it('formats sizes in decimal units', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(7_234_567)).toBe('7.2 MB');
    expect(formatBytes(48_200_000)).toBe('48.2 MB');
    expect(formatBytes(123_400_000)).toBe('123 MB');
    expect(formatBytes(1_500_000_000)).toBe('1.5 GB');
    expect(formatBytes(999_999)).toBe('1.0 MB');
  });

  it('formats counts with separators', () => {
    expect(formatCount(31234)).toBe('31,234');
  });

  it('says when a file was opened, relative to now', () => {
    const now = new Date(2026, 11, 13, 19, 0).getTime();
    expect(formatWhen(new Date(2026, 11, 13, 18, 42).getTime(), now)).toBe('Today, 18:42');
    expect(formatWhen(new Date(2026, 11, 13, 7, 5).getTime(), now)).toBe('Today, 07:05');
    expect(formatWhen(new Date(2026, 11, 12, 23, 59).getTime(), now)).toBe('Yesterday');
    expect(formatWhen(new Date(2026, 11, 10, 12, 0).getTime(), now)).toBe('3 days ago');
    expect(formatWhen(new Date(2026, 11, 2, 12, 0).getTime(), now)).toBe('Dec 2');
    expect(formatWhen(new Date(2025, 11, 2, 12, 0).getTime(), now)).toBe('Dec 2, 2025');
    // A clock set back: still "today", never "-1 days ago".
    expect(formatWhen(now + 60_000, now)).toMatch(/^Today/);
  });

  it('formats the time an open has taken', () => {
    expect(formatElapsed(0)).toBe('0 s');
    expect(formatElapsed(4_900)).toBe('4 s');
    expect(formatElapsed(65_000)).toBe('1 min 05 s');
    expect(formatElapsed(-5)).toBe('0 s');
  });
});

describe('class names from ids', () => {
  it('turns a class id into its qualified name', () => {
    expect(qualifiedName('Lcom/a/Outer$Inner;')).toBe('com.a.Outer$Inner');
    expect(qualifiedName('LRoot;')).toBe('Root');
  });

  it('takes the package of a class id', () => {
    expect(packageName('Lcom/a/B;')).toBe('com.a');
    expect(packageName('Lcom/a/Outer$Inner;')).toBe('com.a');
    expect(packageName('LRoot;')).toBe('');
  });
});
