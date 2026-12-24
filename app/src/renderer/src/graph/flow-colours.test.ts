import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrastRatio, resolveToken, type DesignTokens } from '@shared/design-tokens';

const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
const tokens = JSON.parse(read('../../../../../docs/design-system/tokens.json')) as DesignTokens;
const css = read('./FlowPane.module.css');

/** The colour a variable of the CSS stands for. */
function colour(variable: string): string {
  const [, group, name] = /^--(color|syntax)-(.+)$/.exec(variable) ?? [];
  const from = group === 'syntax' ? tokens.semantic.syntax : tokens.semantic.color;
  return resolveToken(tokens, from[name ?? ''] ?? '');
}

/** What the CSS of the blocks and lines draws with, so that a new colour is checked too. */
const used = (pattern: RegExp) => [...new Set([...css.matchAll(pattern)].map((m) => m[1] ?? ''))];
const behind = ['--color-bg-editor', '--color-bg-overlay'].map(colour);

describe('the colours of a flow graph', () => {
  it('reads each text at 4.5:1 on the graph and on a block', () => {
    const texts = used(/(?<![-\w])color: var\((--(?:color|syntax)-[\w-]+)\)/g);
    expect(texts.length).toBeGreaterThan(8);
    // The labels take the colour of their line.
    texts.push('--color-success', '--color-danger', '--color-warning');
    for (const text of texts) {
      for (const back of behind) {
        expect(contrastRatio(colour(text), back), `${text} on ${back}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('sees each line at 3:1', () => {
    const lines = used(/--flow-line: var\((--[\w-]+)\)/g);
    expect(lines).toHaveLength(4);
    lines.push('--color-focus-ring', '--color-accent');
    for (const line of lines) {
      for (const back of behind) {
        expect(contrastRatio(colour(line), back), `${line} on ${back}`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});
