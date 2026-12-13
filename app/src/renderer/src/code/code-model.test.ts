import { describe, expect, it } from 'vitest';
import type { CodeAnnotation } from '@shared/protocol';
import {
  classPath,
  headerMarks,
  declarationOf,
  indentLevels,
  jadxWarnings,
  semanticMarks,
} from './code-model';

const CODE = [
  'package com.a;',
  '',
  'public class Outer {',
  '    public static final int MAX = 3;',
  '    private int count;',
  '',
  '    public Outer() {',
  '        super();',
  '        this.count = MAX;',
  '    }',
  '',
  '    static class Inner {',
  '    }',
  '}',
].join('\n');

const at = (text: string, nth = 0): [number, number] => {
  let from = -1;
  for (let i = 0; i <= nth; i++) from = CODE.indexOf(text, from + 1);
  return [from, from + text.length];
};

const ANNOTATIONS: CodeAnnotation[] = [
  [...at('com.a'), 'package', 'pkg:com.a', true],
  [...at('Outer'), 'class', 'Lcom/a/Outer;', true],
  [...at('MAX'), 'constant', 'Lcom/a/Outer;->MAX:I', true],
  [...at('count'), 'field', 'Lcom/a/Outer;->count:I', true],
  [...at('Outer', 1), 'method', 'Lcom/a/Outer;-><init>()V', true],
  [...at('super'), 'method', 'Ljava/lang/Object;-><init>()V', false],
  [...at('count', 1), 'field', 'Lcom/a/Outer;->count:I', false],
  [...at('MAX', 1), 'constant', 'Lcom/a/Outer;->MAX:I', false],
  [...at('Inner'), 'class', 'Lcom/a/Outer$Inner;', true],
];

describe('semanticMarks', () => {
  it('colours each symbol by its kind, declarations heavier', () => {
    const marks = semanticMarks(CODE, ANNOTATIONS).map((m) => [
      CODE.slice(m.from, m.to),
      m.className,
    ]);
    expect(marks).toEqual([
      ['com.a', 'tok-package tok-decl'],
      ['Outer', 'tok-type tok-decl'],
      ['MAX', 'tok-constant tok-decl'],
      ['count', 'tok-field tok-decl'],
      ['Outer', 'tok-method tok-decl'],
      // `super` is a constructor call for jadx, and a keyword for the reader: left out.
      ['count', 'tok-field'],
      ['MAX', 'tok-constant'],
      ['Inner', 'tok-type tok-decl'],
    ]);
  });

  it('leaves unknown kinds and broken ranges to the grammar', () => {
    const odd = [
      [0, 7, 'module', 'x', false],
      [5, 5, 'field', 'x', false],
      [10, CODE.length + 1, 'field', 'x', false],
    ] as unknown as CodeAnnotation[];
    expect(semanticMarks(CODE, odd)).toEqual([]);
  });
});

describe('jadxWarnings', () => {
  it('finds jadx warnings and errors in block and line comments, not other comments', () => {
    const code = [
      '/* loaded from: classes.dex */',
      '    /* JADX WARN: Multi-variable type inference failed */',
      '    // JADX WARNING: Removed duplicated region',
      '    /* JADX ERROR: Method load error\n        jadx.core.utils... */',
      '    /* Code decompiled incorrectly */',
    ].join('\n');
    const found = jadxWarnings(code).map((m) => code.slice(m.from, m.to));
    expect(found).toEqual([
      '/* JADX WARN: Multi-variable type inference failed */',
      '// JADX WARNING: Removed duplicated region',
      '/* JADX ERROR: Method load error\n        jadx.core.utils... */',
    ]);
  });
});

describe('headerMarks', () => {
  it('colours packages grey and classes in straw on package and import lines', () => {
    const code = [
      'package com.a;',
      'import android.content.Context;',
      'import android.content.DialogInterface.OnClickListener;',
      'import defpackage.f5;',
      'import java.util.*;',
      'import static java.lang.Math.max;',
      '    String importer = "import x.Y;";',
    ].join('\n');
    const marks = headerMarks(code).map((m) => `${code.slice(m.from, m.to)}:${m.className.slice(4)}`);
    expect(marks).toEqual([
      'com:package',
      'a:package',
      'android:package',
      'content:package',
      'Context:type',
      'android:package',
      'content:package',
      'DialogInterface:type',
      'OnClickListener:type',
      'defpackage:package',
      'f5:type',
      'java:package',
      'util:package',
      'java:package',
      'lang:package',
      'Math:type',
    ]);
  });
});

describe('indentLevels', () => {
  it('counts levels of four spaces', () => {
    expect(indentLevels('a\n    b\n        c\n      d')).toEqual([0, 1, 2, 1]);
  });

  it('runs the guides of a block through its blank lines', () => {
    expect(indentLevels(CODE)).toEqual([0, 0, 0, 1, 1, 1, 1, 2, 2, 1, 1, 1, 1, 0]);
  });

  it('closes them at the edges of the code', () => {
    expect(indentLevels('\n    a\n\n')).toEqual([0, 1, 0, 0]);
  });
});

describe('declarationOf', () => {
  it('finds where a symbol is declared, not where it is used', () => {
    expect(declarationOf(ANNOTATIONS, 'Lcom/a/Outer;->count:I')).toEqual({
      from: at('count')[0],
      to: at('count')[1],
    });
    expect(declarationOf(ANNOTATIONS, 'Lcom/a/Nope;')).toBeNull();
  });
});

describe('classPath', () => {
  it('names the classes from the top-level one down, as the code names them', () => {
    expect(classPath(CODE, ANNOTATIONS, 'Lcom/a/Outer$Inner;')).toEqual(['Outer', 'Inner']);
    expect(classPath(CODE, ANNOTATIONS, 'Lcom/a/Outer;')).toEqual(['Outer']);
  });

  it('skips a $ that is part of a name', () => {
    const code = 'class A$b {}';
    const annotations: CodeAnnotation[] = [[6, 9, 'class', 'LA$b;', true]];
    expect(classPath(code, annotations, 'LA$b;')).toEqual(['A$b']);
  });
});
