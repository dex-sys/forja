import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildTokensCss,
  contrastRatio,
  contrastReport,
  resolveToken,
  type DesignTokens,
} from './design-tokens';

const docs = new URL('../../../docs/design-system/', import.meta.url);
const tokens = JSON.parse(readFileSync(new URL('tokens.json', docs), 'utf8')) as DesignTokens;

describe('design tokens', () => {
  it('computes WCAG contrast ratios', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#777777')).toBe(1);
    // A known pair: #767676 on white is the classic 4.54:1.
    expect(contrastRatio('#767676', '#FFFFFF')).toBeCloseTo(4.54, 2);
  });

  it('meets every declared contrast minimum (AA)', () => {
    const report = contrastReport(tokens);
    expect(report.length).toBeGreaterThanOrEqual(83);
    expect(report.filter((r) => !r.ok).map((r) => `${r.fg} on ${r.bg}: ${r.ratio}`)).toEqual([]);
  });

  it('resolves references to primitives and rejects broken ones', () => {
    expect(resolveToken(tokens, '{ember.500}')).toBe('#A8463B');
    expect(resolveToken(tokens, '#123456')).toBe('#123456');
    expect(() => resolveToken(tokens, '{ember.999}')).toThrow('Broken token reference');
  });

  it('turns every duration to 0 under prefers-reduced-motion', () => {
    const css = buildTokensCss(tokens);
    const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    const durations = Object.keys(tokens.motion).filter((k) => k.startsWith('duration-'));
    expect(durations.length).toBeGreaterThan(0);
    for (const d of durations) expect(reduced).toContain(`--motion-${d}: 0ms;`);
  });

  it('emits a variable for every semantic token, with no unresolved references', () => {
    const css = buildTokensCss(tokens);
    for (const name of Object.keys(tokens.semantic.color)) {
      expect(css).toContain(`--color-${name}:`);
    }
    for (const name of Object.keys(tokens.semantic.syntax)) {
      expect(css).toContain(`--syntax-${name}:`);
    }
    expect(css).not.toMatch(/\{[\w-]+\.[\w-]+\}/);
  });

  it('keeps the copy the mockups use in sync (npm run tokens:docs)', () => {
    expect(readFileSync(new URL('tokens.css', docs), 'utf8')).toBe(buildTokensCss(tokens));
  });
});
