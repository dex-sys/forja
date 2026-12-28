import { describe, expect, it } from 'vitest';
import type { CodeAnnotation, NodeDescription } from '@shared/protocol';
import { apkName, linesOf, localLines, MAX_LINE } from './symbol-info';

const found = (id: string, part: Partial<NodeDescription>): NodeDescription => ({
  id,
  kind: id.includes('(') ? 'method' : id.includes('->') ? 'field' : 'class',
  name: 'run',
  owner: 'B',
  classId: 'La/B;',
  top: 'B',
  pkg: 'a',
  params: null,
  order: 0,
  signature: 'the signature',
  ...part,
});
const RUN = 'La/B;->run(I)V';

describe('the name in the APK', () => {
  it('is the class and the member, from the id', () => {
    expect(apkName('La/B$C;->f:Ljava/lang/String;')).toBe('a.B$C.f');
    expect(apkName(RUN)).toBe('a.B.run');
    expect(apkName('La/b/C;')).toBe('a.b.C');
    expect(apkName('LFoo$;')).toBe('Foo$');
  });

  it('of a constructor or a static initializer is its class', () => {
    expect(apkName('La/B$C;-><init>(I)V')).toBe('a.B$C');
    expect(apkName('La/B;-><clinit>()V')).toBe('a.B');
  });
});

describe('the lines of a class, method or field', () => {
  it('are only the signature when the app shows the name of the APK', () => {
    expect(linesOf('run', RUN, found(RUN, {}))).toEqual(['the signature']);
    const inner = 'La/B$C;';
    expect(linesOf('C', inner, found(inner, { name: 'C', owner: 'B.C' }))).toHaveLength(1);
    // With no package, and a `$` that ends the name.
    const odd = 'LFoo$;';
    expect(linesOf('Foo$', odd, found(odd, { name: 'Foo$', owner: 'Foo$', pkg: '' }))).toHaveLength(1);
    const init = 'La/B$C;-><init>()V';
    const made = found(init, { kind: 'constructor', name: 'C', owner: 'B.C' });
    expect(linesOf('C', init, made)).toHaveLength(1);
  });

  it('have the name of the APK when the member, its class or its package has another', () => {
    const both = ['the signature', 'In the APK: a.B.run'];
    expect(linesOf('open', RUN, found(RUN, { name: 'open' }))).toEqual(both);
    expect(linesOf('run', RUN, found(RUN, { owner: 'Client' }))).toEqual(both);
    expect(linesOf('run', RUN, found(RUN, { pkg: 'p000a' }))).toEqual(both);
  });

  it('say so when the engine cannot tell the signature', () => {
    expect(linesOf('run', RUN, null)).toEqual([
      'run',
      'In the APK: a.B.run',
      'Signature not available',
    ]);
  });

  it('spell out what cannot be seen, and are cut', () => {
    const id = 'La/B;->x\u202Ey:I';
    const lines = linesOf('z', id, found(id, { name: 'z', signature: 'int B.\u202Ez' }));
    expect(lines).toEqual(['int B.U+202Ez', 'In the APK: a.B.xU+202Ey']);
    // A line break would pass for a line of the app.
    const fake = 'La/B;->x\nint y\u007f:I';
    expect(linesOf('z', fake, found(fake, { name: 'z', signature: 'int B.z' }))).toEqual([
      'int B.z',
      'In the APK: a.B.xU+000Aint yU+007F',
    ]);
    const long = linesOf('run', RUN, found(RUN, { signature: 'a'.repeat(5000) }));
    expect(long[0]).toBe(`${'a'.repeat(MAX_LINE)}…`);
  });
});

describe('the lines of a variable', () => {
  const code = 'class A {\n    void f(int size) {\n        use(size);\n    }\n}\n';
  const at = code.indexOf('size');
  const annotations: CodeAnnotation[] = [[at, at + 4, 'local', 'L@1', true]];

  it('are the line that declares it, and its number', () => {
    expect(localLines(code, annotations, 'L@1')).toEqual([
      'void f(int size) {',
      'Declared on line 2',
    ]);
    expect(localLines(code, annotations, 'L@2')).toBeNull();
  });

  it('are cut around the name when it is far along a long line', () => {
    const long = `class A {\n    void f(${'int other, '.repeat(90)}String last) {\n`;
    const from = long.indexOf('last');
    const [text, where] = localLines(long, [[from, from + 4, 'local', 'L@1', true]], 'L@1') ?? [];
    expect(text).toMatch(/^….*, String last\) \{$/);
    expect(where).toBe('Declared on line 2');
  });
});
