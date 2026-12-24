import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrastRatio, resolveToken, type DesignTokens } from '@shared/design-tokens';
import type { TraceEdge, TraceNode } from '@shared/protocol';
import { exportHtml, fitLabel, type About } from './export';
import { SCRIPT, STYLE } from './export-assets';
import { esc, html } from './export-html';
import { ALL, type Filter } from './filter';
import { edge, node, result } from './fixtures';
import { buildDrawing } from './model';

const about = (more: Partial<About> = {}): About => ({
  name: 'userId',
  project: { name: 'app.apk', sha256: 'ab'.repeat(32), jadxVersion: '1.5.2' },
  forjaVersion: '0.3.0',
  status: 'done',
  date: new Date('2026-12-23T10:22:33Z'),
  ...more,
});

function made(
  nodes: readonly TraceNode[],
  edges: readonly TraceEdge[],
  more: Partial<About> = {},
  filter: Filter = ALL,
): string {
  return exportHtml(buildDrawing(result(nodes, edges), filter), about(more));
}

const unescaped = (text: string) =>
  text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&');

/** The rows of a table of the document, as the texts of their cells. */
function rows(doc: string, id: string): string[][] {
  const table = new RegExp(`<table id="${id}">[\\s\\S]*?<tbody>([\\s\\S]*?)</tbody>`).exec(doc)?.[1];
  return [...(table ?? '').matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(([, row = '']) =>
    [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(([, cell = '']) =>
      unescaped(cell.replaceAll('</div><div>', ' | ').replace(/<[^>]*>/g, '')),
    ),
  );
}

const main = node('main', { origin: true, params: '(int)', cuts: [{ why: 'limit', count: 3 }] });
const sink = node('sink', { library: true, enter: null, cuts: [{ why: 'native', count: 1 }] });
const made2 = node('Made', { kind: 'constructor', owner: 'Made' });

describe('exportHtml', () => {
  it('lists every function and every path, as they are', () => {
    const doc = made(
      [main, sink, made2],
      [
        edge(0, 1, { places: [{ methodId: main.id, offset: 31 }] }),
        edge(2, 0, {
          way: 'field',
          field: 'token',
          certain: false,
          places: [
            { methodId: 'La/b/Outer$In;->get()I', offset: -2 },
            { methodId: main.id, offset: 0 },
          ],
        }),
        edge(1, 0, { way: 'return', places: [] }),
        edge(0, 2, { arg: 0, places: [] }),
      ],
    );
    expect(rows(doc, 'functions')).toEqual([
      ['1', 'main(int)', 'MAIN', 'a', 'Start | 3 more functions not shown'],
      ['2', 'sink', 'SINK', 'a', 'Library | Not followed: native code'],
      ['3', 'new Made', 'Made', 'a', ''],
    ]);
    expect(rows(doc, 'paths')).toEqual([
      ['1. MAIN.main', '2. SINK.sink', 'argument 1', 'certain', 'MAIN.main, 0x1f'],
      [
        '3. new Made',
        '1. MAIN.main',
        'field token',
        'possible',
        'Outer.In.get, on entry | MAIN.main, 0x0',
      ],
      ['2. SINK.sink', '1. MAIN.main', 'returned', 'certain', ''],
      ['1. MAIN.main', '3. new Made', 'the object', 'certain', ''],
    ]);
    // The graph: a box for each node, a line for each pair, dashed where none is certain.
    expect(doc.match(/<rect class="box[^"]*"/g)).toHaveLength(3 + 2);
    expect(doc.match(/<path class="edge[^"]*"/g)).toHaveLength(2 + 2);
    expect(doc).toContain('<title>Trace of userId in MAIN.main</title>');
    expect(doc).toContain('<meta name="generator" content="Forja 0.3.0">');
    for (const text of ['app.apk', 'ab'.repeat(32), 'Forja 0.3.0, jadx 1.5.2', '2026-12-23T10:22Z']) {
      expect(doc).toContain(text);
    }
    // A limit's cut is not a path: it says how many functions are missing.
    expect(doc).toContain(
      'The trace had finished. 3 more are not shown. 1 path was not followed.',
    );
  });

  it('says what the filters hide and that the trace was stopped', () => {
    const doc = made(
      [node('a', { origin: true }), node('b')],
      [edge(0, 1, { certain: false })],
      { status: 'stopped' },
      { ...ALL, possible: false },
    );
    expect(doc).toContain(
      'Both ways, possible paths hidden, library functions shown. The filters hide 1 function. ' +
        'The trace was stopped: the graph is not complete.',
    );
    expect(doc).toContain('No paths are shown.');
  });

  it('says what the limit left out, even if the filters hide where', () => {
    const cut = (name: string) =>
      node(name, { cuts: [{ why: 'limit', count: 80 }], library: name !== 'a' });
    const nodes = [node('a', { origin: true }), cut('b'), cut('c'), cut('d')];
    const edges = [edge(0, 1), edge(0, 2), edge(0, 3)];
    const trace = { ...result(nodes, edges), limit: 4 };
    for (const filter of [ALL, { ...ALL, libraries: false }]) {
      const doc = exportHtml(buildDrawing(trace, filter), about());
      expect(doc).toContain('The trace had finished. The limit of 4 leaves out 240 more.');
      expect(doc).not.toContain('not followed.');
    }
  });

  it('never drops a piece of a label without saying so', () => {
    const label = (...pieces: [string, 'text' | 'field' | 'mark'][]) =>
      fitLabel(pieces.map(([text, kind]) => ({ text, kind })))
        .map((p) => p.text)
        .join('');
    const mark: [string, 'mark'] = [', possible', 'mark'];
    const sep: [string, 'text'] = [', ', 'text'];
    expect(label(['argument 1', 'text'], mark)).toBe('argument 1, possible');
    expect(
      label(['argument 1', 'text'], sep, ['argument 2', 'text'], sep, ['argument 3', 'text']),
    ).toBe('argument 1, argument 2…');
    // The mark stays, though what it marks is cut.
    expect(label(['argument 1', 'text'], sep, ['argument 2', 'text'], mark)).toBe(
      'argument 1, …, possible',
    );
    expect(label(['aVeryLongFieldNameThatDoesNotFit', 'field'], mark)).toBe('aVeryLongFi…, possible');
    expect(label(['argument 1', 'text'], mark, sep, ['argument 2', 'text'])).toBe(
      'argument 1, possible, …',
    );
  });

  it('cuts names by the width they are drawn with', () => {
    for (const name of ['\u200b'.repeat(15), '\u4e00'.repeat(30), 'n'.repeat(99)]) {
      const doc = made(
        [node('x', { id: 'x', name, owner: name, origin: true }), node('y')],
        [edge(0, 1, { way: 'field', field: name })],
      );
      const texts = [...doc.matchAll(/<text class="(title|owner|label)"[^>]*>([\s\S]*?)<\/text>/g)];
      const cut = texts.map(([, , text = '']) => text.replace(/<[^>]*>/g, '')).filter((t) => t.includes('…'));
      expect(cut).toHaveLength(3);
      for (const text of cut) {
        const cells = Array.from(text).reduce((n, c) => n + (c === '\u4e00' ? 2 : 1), 0);
        expect(cells).toBeLessThanOrEqual(39);
      }
      // The whole name is in the tooltips and the tables.
      expect(rows(doc, 'functions')[0]?.[1]).toBe(unescaped(esc(name)));
    }
  });

  it('shows hostile names as text', () => {
    const hostile = [
      '<script>alert(1)</script>',
      '"><img src=x onerror=alert(1)>',
      "' onload='x",
      '</title></style></script></svg>',
      '&amp; <style>',
      'a\u202eb\0c\nd\ud800e\u007f',
    ];
    for (const name of hostile) {
      const bad = node('x', {
        id: 'x',
        name,
        owner: name,
        packageName: name,
        params: name,
        origin: true,
      });
      const lib = node('y', { name, owner: name, library: true, enter: null });
      const doc = made(
        [bad, lib],
        [
          edge(0, 1, {
            way: 'field',
            field: name,
            places: [{ methodId: `L${name};->${name}()V`, offset: 0 }],
          }),
        ],
        { name, project: { name, sha256: name, jadxVersion: name }, forjaVersion: name },
      );
      expect(doc.match(/<script/gi)).toHaveLength(1);
      expect(doc.match(/<\/script/gi)).toHaveLength(1);
      expect(doc.match(/<style/gi)).toHaveLength(1);
      expect(doc.match(/<\/style/gi)).toHaveLength(1);
      expect(doc).not.toMatch(/<img/i);
      for (const [tag] of doc.matchAll(/<[^>]*>/g)) {
        const bare = tag.replace(/"[^"]*"/g, '""');
        expect(bare).not.toMatch(/\son\w+\s*=|\sstyle\s*=|\ssrc\s*=|\shref\s*=/i);
      }
      // eslint-disable-next-line no-control-regex -- what must not be there
      expect(doc).not.toMatch(/[\x00-\x09\x0b-\x1f\x7f\u202e\ud800]/);
      // Spelled out, then escaped: what the table's cell reads is the name.
      expect(rows(doc, 'functions')[0]?.[2]).toBe(unescaped(esc(name)));
    }
    expect(unescaped(esc('a\u202eb\0c\nd\ud800e\u007f&amp;'))).toBe(
      'aU+202EbU+0000cU+000AdU+D800eU+007F&amp;',
    );
  });

  it('escapes all that is interpolated, once', () => {
    const inner = html`<b>${'<&>'}</b>`;
    expect(html`<p title="${`"'`}">${inner}${[inner]}${7}</p>`.text).toBe(
      '<p title="&quot;&#39;"><b>&lt;&amp;&gt;</b><b>&lt;&amp;&gt;</b>7</p>',
    );
  });

  it('asks nothing of the network and has its own policy', () => {
    const doc = made([main, sink], [edge(0, 1)]);
    expect(doc).not.toMatch(/https?:|\/\/|\sstyle=|@import|url\(/i);
    expect(doc.startsWith('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy"')).toBe(true);
    const hash = (tag: string) => {
      const text = new RegExp(`<${tag}>([\\s\\S]*)</${tag}>`).exec(doc)?.[1] ?? '';
      return createHash('sha256').update(text).digest('base64');
    };
    expect(doc).toContain(
      `content="default-src 'none'; style-src 'sha256-${hash('style')}'; ` +
        `script-src 'sha256-${hash('script')}'; base-uri 'none'; form-action 'none'"`,
    );
    expect(doc).toContain(`<style>${STYLE}</style>`);
    expect(doc).toContain(`<script>${SCRIPT}</script>`);
    // The CSSOM would be refused by the policy as a style attribute is.
    expect(SCRIPT).not.toMatch(/\.style|innerHTML|eval|cssText/);
  });

  it('has colours that can be read, dark and light', () => {
    const tokens = JSON.parse(
      readFileSync(new URL('../../../../../docs/design-system/tokens.json', import.meta.url), 'utf8'),
    ) as DesignTokens;
    const [dark = {}, light = {}] = [...STYLE.matchAll(/:root \{([\s\S]*?)\}/g)].map(
      ([, block = '']): Record<string, string> =>
        Object.fromEntries(
          [...block.matchAll(/--([\w-]+): (#\w{6});/g)].map(([, name = '', hex = '']) => [name, hex]),
        ),
    );
    // The dark set is the app's.
    const app = (name: string) => resolveToken(tokens, tokens.semantic.color[name] ?? '');
    expect(dark).toMatchObject({
      page: app('bg-app'),
      bg: app('bg-editor'),
      box: app('bg-overlay'),
      fg: app('fg-default'),
      muted: app('fg-muted'),
      control: app('line-control'),
      edge: app('fg-subtle'),
      accent: app('accent'),
      warning: app('warning'),
      method: resolveToken(tokens, tokens.semantic.syntax.method ?? ''),
      field: resolveToken(tokens, tokens.semantic.syntax.field ?? ''),
    });
    for (const set of [dark, light]) {
      const ratio = (fg: string, bg: string) => contrastRatio(set[fg] ?? '', set[bg] ?? '');
      for (const fg of ['fg-strong', 'fg', 'muted', 'warning', 'method', 'field', 'accent-text']) {
        for (const bg of ['page', 'bg', 'box']) {
          expect(ratio(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      }
      for (const line of ['edge', 'control', 'accent', 'focus']) {
        expect(ratio(line, 'bg'), line).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('makes a large graph fast, and small enough to save', () => {
    const nodes = Array.from({ length: 2000 }, (_, i) => node(`f${String(i)}`, { origin: i === 0 }));
    const edges = Array.from({ length: 8000 }, (_, i) => edge(i % 1999, ((i * 7) % 1999) + 1));
    const drawing = buildDrawing(result(nodes, edges), ALL);
    const before = performance.now();
    const doc = exportHtml(drawing, about());
    expect(performance.now() - before).toBeLessThan(1000);
    expect(Buffer.byteLength(doc)).toBeLessThan(32 * 1024 * 1024);
    expect(rows(doc, 'functions')).toHaveLength(2000);
    expect(rows(doc, 'paths')).toHaveLength(8000);
  }, 60_000);
});
