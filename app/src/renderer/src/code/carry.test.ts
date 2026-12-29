import { describe, expect, it } from 'vitest';
import type { AnnotationKind, CodeAnnotation } from '@shared/protocol';
import {
  anchorOf,
  carry,
  isIn,
  renameTargetOf,
  revealSpot,
  scrollLeftFor,
  staleSpot,
  usageTargetOf,
  type CodeSpot,
} from './code-model';

/** Code with its symbols marked as `{id|name}`; a local's id is told apart by its place. */
function code(marked: string) {
  let text = '';
  const annotations: CodeAnnotation[] = [];
  let last = 0;
  for (const m of marked.matchAll(/\{([^|{}]+)\|([^{}]+)\}/g)) {
    const [all, id = '', name = ''] = m;
    text += marked.slice(last, m.index);
    const start = text.length;
    const local = id.startsWith('#');
    const kind: AnnotationKind = local ? 'local' : 'field';
    const end = start + name.length;
    annotations.push(
      local
        ? [start, end, kind, `local:${String(start)}`, false, `La;->m()V${id}`]
        : [start, end, kind, id, false],
    );
    text += name;
    last = m.index + all.length;
  }
  return { code: text + marked.slice(last), annotations };
}

describe('carry', () => {
  const old = code('x = {La;->f:I|a};\n{#v|i} = 1;\nuse({#v|i});\nuse({#v|i}); done();\n');

  it('keeps the caret on the same use of a symbol when names before it change length', () => {
    const next = code(
      'import b;\nx = {La;->f:I|longer};\n{#v|count} = 1;\nuse({#v|count});\nuse({#v|count}); done();\n',
    );
    const third = old.code.lastIndexOf('i)');
    expect(carry(old, next, third)).toBe(next.code.lastIndexOf('count)'));
    // After the name: as far after it.
    const after = old.code.indexOf('done');
    expect(carry(old, next, after)).toBe(next.code.indexOf('done'));
    // Inside a name that got shorter.
    expect(carry(next, old, next.code.indexOf('longer') + 5)).toBe(old.code.indexOf('a;') + 1);
  });

  it('falls back to the line and column where there is no symbol', () => {
    expect(carry(old, code('y\nzz = 2;\n'), 0)).toBe(0);
  });
});

describe('a place left behind (#196)', () => {
  const old = code('int {La;->f:I|a};\nvoid {La;->m()V|m}() {\n  {La;->f:I|a} = 1;\n}\n');
  const next = code(
    '// was a\nint {La;->f:I|total};\n// was m\nvoid {La;->m()V|run}() {\n  {La;->f:I|total} = 1;\n}\n',
  );
  const lineOf = (text: string, at: number) => text.slice(0, at).split('\n').length;
  const left = (at: number, top: number): CodeSpot => {
    const anchor = anchorOf(old, at);
    const topAnchor = anchorOf(old, top);
    return {
      at,
      view: 'java',
      position: { line: lineOf(old.code, at), column: 1 },
      top: lineOf(old.code, top),
      scroll: { line: top, offset: -4, left: 300 },
      ...(anchor && { anchor }),
      ...(topAnchor && { topAnchor }),
    };
  };

  it('is found by its symbol in the renamed code, and so is the first line in sight', () => {
    const spot = left(old.code.lastIndexOf('a = 1'), old.code.indexOf('  a = 1'));
    const there = revealSpot(next, staleSpot(spot) as CodeSpot);
    expect(there.from).toBe(next.code.lastIndexOf('total = 1'));
    expect(there.scroll).toEqual({ line: next.code.indexOf('  total = 1'), offset: -4, left: 300 });
    // The same code: as it was.
    expect(revealSpot(old, spot)).toMatchObject({ from: spot.at, scroll: spot.scroll });
  });

  it('stays at the start of a declaration, under what jadx says of its name', () => {
    const spot = left(old.code.indexOf('void'), old.code.indexOf('void'));
    const there = revealSpot(next, staleSpot(spot) as CodeSpot);
    expect(there.from).toBe(next.code.indexOf('void'));
    expect(there.scroll?.line).toBe(next.code.indexOf('void'));
  });

  it('keeps the caret in sight sideways if it was', () => {
    // It went to the left of what is seen, then to the right; still seen; and not seen before.
    expect(scrollLeftFor(1000, 1200, 40, 500)).toBe(40);
    expect(scrollLeftFor(100, 200, 900, 500)).toBe(400);
    expect(scrollLeftFor(100, 200, 300, 500)).toBe(100);
    expect(scrollLeftFor(1000, 40, 60, 500)).toBe(1000);
  });

  it('is found by its line and column if its symbol is gone', () => {
    const spot = left(old.code.lastIndexOf('a = 1'), 0);
    const other = code('one\ntwo\nthree\n');
    expect(revealSpot(other, staleSpot(spot) as CodeSpot).from).toBe(other.code.indexOf('three'));
  });

  it('is not tied to a local named only by where it is written', () => {
    const local: CodeAnnotation = [4, 5, 'local', 'local:4', false];
    expect(anchorOf({ code: 'int i;', annotations: [local] }, 5)).toBeNull();
  });
});

describe('what a rename is of', () => {
  const at = (kind: AnnotationKind, id: string, written: string, renameId?: string) => {
    const end = written.length;
    return renameTargetOf(
      written,
      renameId === undefined ? [0, end, kind, id, false] : [0, end, kind, id, false, renameId],
    );
  };

  it('takes a constructor for its class, and no package, keyword or unnamed local', () => {
    expect(at('method', 'La/B;-><init>()V', 'B')).toMatchObject({ node: 'La/B;', name: 'B' });
    expect(at('method', 'La/B;-><init>()V', 'this')).toBeNull();
    expect(at('package', 'pkg:a', 'a')).toBeNull();
    expect(at('local', 'local:1', 'i')).toBeNull();
    expect(at('local', 'local:1', 'i', 'La;->m()V#arg:0')?.node).toBe('La;->m()V#arg:0');
  });

  it('names a local for good in its usages, and tells which classes an id is of', () => {
    expect(usageTargetOf('i', [0, 1, 'local', 'local:0', true, 'La;->m()V#arg:0'])?.nodeId).toBe(
      'La;->m()V#arg:0',
    );
    const tops = new Set(['La/B;']);
    expect(['La/B;', 'La/B$C;->f:I', 'La/B;->m()V#arg:0'].every((id) => isIn(id, tops))).toBe(true);
    expect(isIn('La/BC;', tops)).toBe(false);
  });
});
