import type { AnnotationKind, CodeAnnotation } from '@shared/protocol';
import { describe, expect, it } from 'vitest';
import { canTrace, constructionAt, externalCallAt, externalSmaliCallAt, traceSymbolOf } from './code-model';

const at = (kind: AnnotationKind, nodeId = 'x', declaration = false): CodeAnnotation => [
  4, 8, kind, nodeId, declaration,
];

describe('whether there is a value to trace', () => {
  it('takes a local, declared there or used', () => {
    expect(canTrace(at('local'), 'java')).toBe(true);
    expect(canTrace(at('local', 'local:1', true), 'java')).toBe(true);
  });

  it('takes a field and a constant', () => {
    expect(canTrace(at('field', 'La;->f:I'), 'java')).toBe(true);
    expect(canTrace(at('constant', 'La;->F:I', true), 'java')).toBe(true);
  });

  it('takes a call that returns something', () => {
    expect(canTrace(at('method', 'La;->m()I'), 'java')).toBe(true);
    expect(canTrace(at('method', 'La;->m()V'), 'java')).toBe(false);
    // A constructor returns nothing either.
    expect(canTrace(at('method', 'La;-><init>()V'), 'java')).toBe(false);
  });

  it('does not take the declaration of a method, a class, a package or nothing', () => {
    expect(canTrace(at('method', 'La;->m()I', true), 'java')).toBe(false);
    expect(canTrace(at('class', 'La;'), 'java')).toBe(false);
    expect(canTrace(at('package', 'a'), 'java')).toBe(false);
    expect(canTrace(null, 'java')).toBe(false);
  });

  it('takes nothing outside the Java', () => {
    for (const view of ['smali', 'xml', 'json', 'plain']) {
      expect(canTrace(at('local'), view)).toBe(false);
    }
  });

  it('gives the node, where its name starts and the name', () => {
    expect(
      traceSymbolOf('int size = 0;', [4, 8, 'local', 'local:2', true], 'java', 5),
    ).toEqual({ nodeId: 'local:2', start: 4, name: 'size' });
    expect(traceSymbolOf('int size;', at('local'), 'smali', 5)).toBeNull();
  });
});

describe('a call with no annotation', () => {
  /** What is found with the caret at `^`. */
  const found = (marked: string) =>
    externalCallAt(marked.replace('^', ''), marked.indexOf('^'))?.name ?? null;

  it('takes an identifier with a parenthesis at once, from its start to its end', () => {
    expect(found('id = telephony.^getDeviceId();')).toBe('getDeviceId');
    expect(found('id = telephony.getDe^viceId();')).toBe('getDeviceId');
    expect(found('id = telephony.getDeviceId^();')).toBe('getDeviceId');
    expect(found('log(^trim(x));')).toBe('trim');
  });

  it('does not take a keyword', () => {
    for (const line of ['i^f(x) {', 'whi^le(x) {', 'sup^er();', 'synch^ronized(this) {']) {
      expect(found(line)).toBeNull();
    }
  });

  it('does not take a constructor or an annotation', () => {
    expect(found('x = new Fo^o(1);')).toBeNull();
    expect(found('x = new java.io.Fi^le(path);')).toBeNull();
    expect(found('@Suppress^Lint("x")')).toBeNull();
    // A name that only ends in "new" is not the keyword.
    expect(found('renew.st^art();')).toBe('start');
  });

  it('does not take an identifier with no parenthesis', () => {
    expect(found('int si^ze = 0;')).toBeNull();
    expect(found('getDevice^Id ();')).toBeNull();
    expect(found('a ^= b(1);')).toBeNull();
  });

  it('does not take what is inside a string or a comment', () => {
    expect(found('s = "call ge^t() now";')).toBeNull();
    expect(found("c = 'a'; // then ru^n()")).toBeNull();
    expect(found('/*\n * ru^n()\n */')).toBeNull();
    // After them, it does.
    expect(found('s = "//"; ru^n();')).toBe('run');
  });

  it('is traced without a node, in Java alone', () => {
    expect(traceSymbolOf('a.run();', null, 'java', 3)).toEqual({ start: 2, name: 'run' });
    expect(traceSymbolOf('a.run();', null, 'smali', 3)).toBeNull();
  });

  it('is not looked for where there is an annotation', () => {
    const annotation: CodeAnnotation = [2, 5, 'method', 'La;->run()V', false];
    expect(traceSymbolOf('a.run();', annotation, 'java', 3)).toBeNull();
  });
});

describe('the construction at a place of the Java', () => {
  const found = (marked: string) => {
    const at = constructionAt(marked.replace('^', ''), marked.indexOf('^'));
    return at && [at.name, marked.replace('^', '').slice(at.start, at.end)];
  };

  it('takes the class of a new, wherever its name is written', () => {
    for (const line of [
      'x = new ^Foo(1);',
      'x = new Foo^(1);',
      'f(new Bar(), new Fo^o(new Baz()));',
      'x = new java.i^o.Foo(path);',
      'x = new Outer^.Foo(path);',
      'x = new Fo^o<>();',
      'x = new Fo^o<Map<String, int[]>>(2);',
      's = "//";\nx = new Fo^o() {',
      'f(new Bar(), Fo^o::new);',
      'f(java.i^o.Foo::new, new Bar());',
    ]) {
      expect(found(line)).toEqual(['Foo', 'Foo']);
    }
  });

  it('takes nothing else', () => {
    for (const line of [
      'x = n^ew Foo(1);',
      'x = new Foo(1^);',
      'x = new Fo^o[3];',
      'f(Foo[]::new, Fo^o::newer)',
      's = "Fo^o::new";',
      'x = new int[]{f^oo(1)};',
      'x = Fo^o.make(1);',
      'renew Fo^o(1);',
      's = "new Fo^o(1)";',
      '// new Fo^o(1)',
      '/*\n new Fo^o(1)\n*/',
      '\n^\n',
    ]) {
      expect(found(line)).toBeNull();
    }
  });
});

describe('the outside call of a smali line', () => {
  const found = (marked: string) =>
    externalSmaliCallAt(marked.replace('^', ''), marked.indexOf('^'))?.name ?? null;

  it('takes the name of what an invoke line calls, from its start to its end', () => {
    const call = 'nop\n    invoke-virtual {v0, p1}, Ljava/lang/String;->';
    expect(found(`${call}^concat(Ljava/lang/String;)Ljava/lang/String;\n    nop`)).toBe('concat');
    expect(found(`${call}concat^(Ljava/lang/String;)Ljava/lang/String;`)).toBe('concat');
    expect(found('invoke-direct/range {v0 .. v7}, La/B;-><in^it>(I)V')).toBe('<init>');
    expect(found('invoke-virtual {v0}, [I->cl^one()Ljava/lang/Object;')).toBe('clone');
  });

  it('takes a name with spaces from between its backticks', () => {
    for (const at of ['^two words', 'two^ words', 'two words^']) {
      expect(found(`invoke-static {}, Lcom/\`a b\`/\`C D\`;->\`${at}\`(I)V`)).toBe('two words');
    }
    expect(found('invoke-static {}, Lcom/`a b`/C;->r^un()V')).toBe('run');
    expect(found('invoke-static {}, Lcom/`a^ b`/C;->run()V')).toBeNull();
  });

  it('takes nothing else', () => {
    expect(found('invoke-virtual {v0}, Ljava/la^ng/String;->trim()V')).toBeNull();
    expect(found('invoke-virtual {v0}, Ljava/lang/String;->trim()^V')).toBeNull();
    expect(found('const-string v0, "invoke-virtual {v0}, La;->tr^im()V"')).toBeNull();
    expect(found('iget-object v0, p0, La;->na^me:I')).toBeNull();
    expect(found('\n^\n')).toBeNull();
  });
});
