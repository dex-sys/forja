import { describe, expect, it } from 'vitest';
import type { CodeAnnotation } from '@shared/protocol';
import {
  annotationAt,
  classIdName,
  classPath,
  definitionOf,
  placesOf,
  usageTargetOf,
  headerMarks,
  declarationOf,
  declaredClasses,
  enclosingJava,
  enclosingSmali,
  indentLevels,
  jadxWarnings,
  methodAt,
  semanticMarks,
  smaliClassPath,
  viewOfTarget,
  resolvePlace,
  classAt,
  renameTargetOf,
  writtenName,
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
  it('colours lines that name packages and classes outside ASCII (S2-21)', () => {
    const code = 'package com.p\u0430kg;\nimport com.\u00e9t\u00e9.\u0410pp.Math\u{1D400};\n';
    const marks = headerMarks(code).map((m) => `${code.slice(m.from, m.to)}:${m.className.slice(4)}`);
    expect(marks).toEqual([
      'com:package',
      'p\u0430kg:package',
      'com:package',
      '\u00e9t\u00e9:package',
      '\u0410pp:type',
      'Math\u{1D400}:type',
    ]);
  });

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

describe('annotationAt', () => {
  const [countFrom, countTo] = at('count', 1);
  it('finds the symbol under the caret, its end included', () => {
    expect(annotationAt(ANNOTATIONS, countFrom)?.[3]).toBe('Lcom/a/Outer;->count:I');
    expect(annotationAt(ANNOTATIONS, countFrom + 2)?.[4]).toBe(false);
    expect(annotationAt(ANNOTATIONS, countTo)?.[3]).toBe('Lcom/a/Outer;->count:I');
  });
  it('finds nothing between symbols, before the first or after the last', () => {
    expect(annotationAt(ANNOTATIONS, countTo + 2)).toBeNull();
    expect(annotationAt(ANNOTATIONS, 0)).toBeNull();
    expect(annotationAt(ANNOTATIONS, CODE.length)).toBeNull();
    expect(annotationAt([], 3)).toBeNull();
  });
  it('prefers the symbol starting at the caret to one ending there', () => {
    const touching: CodeAnnotation[] = [
      [0, 3, 'class', 'La;', false],
      [3, 6, 'field', 'La;->b:I', false],
    ];
    expect(annotationAt(touching, 3)?.[3]).toBe('La;->b:I');
  });
});

describe('definitionOf', () => {
  const of = (i: number) => {
    const a = ANNOTATIONS[i];
    if (!a) throw new Error('fixture');
    return definitionOf(CODE, a);
  };
  it('leads a member to the class that declares it', () => {
    expect(of(6)).toEqual({
      nodeId: 'Lcom/a/Outer;->count:I',
      classId: 'Lcom/a/Outer;',
      name: 'count',
    });
  });
  it('leads a class to itself', () => {
    const ref: CodeAnnotation = [...at('Outer', 2), 'class', 'Lcom/a/Outer$Inner;', false];
    expect(definitionOf(CODE, ref)?.classId).toBe('Lcom/a/Outer$Inner;');
  });
  it('keeps a local in the code on screen', () => {
    const local: CodeAnnotation = [...at('count', 1), 'local', 'local:42', false];
    expect(definitionOf(CODE, local)).toEqual({ nodeId: 'local:42', classId: null, name: 'count' });
  });
  it('names a class the Manifest qualifies by its simple name (S2-10)', () => {
    const manifest = '<activity android:name=".ui.Main"/> <service android:name="com.a.Sync"/>';
    const at = (name: string) => [manifest.indexOf(name), manifest.indexOf(name) + name.length] as const;
    const rel: CodeAnnotation = [...at('.ui.Main'), 'class', 'Lcom/a/ui/Main;', false];
    const abs: CodeAnnotation = [...at('com.a.Sync'), 'class', 'Lcom/a/Sync;', false];
    expect(definitionOf(manifest, rel)).toEqual({
      nodeId: 'Lcom/a/ui/Main;',
      classId: 'Lcom/a/ui/Main;',
      name: 'Main',
    });
    expect(usageTargetOf(manifest, abs)).toEqual({ nodeId: 'Lcom/a/Sync;', name: 'Sync', kind: 'class' });
  });
  it('has nothing for a declaration, a package or a keyword', () => {
    expect(of(3)).toBeNull();
    expect(definitionOf(CODE, [...at('com.a'), 'package', 'pkg:com.a', false])).toBeNull();
    expect(of(5)).toBeNull();
  });
});

describe('classIdName', () => {
  it('is the name after the package, inner classes with their $', () => {
    expect(classIdName('Lcom/a/Outer$Inner;')).toBe('Outer$Inner');
    expect(classIdName('LTop;')).toBe('Top');
  });
});

describe('usageTargetOf', () => {
  it('searches for classes, members and locals, declarations included', () => {
    const decl = ANNOTATIONS[3];
    const ref = ANNOTATIONS[6];
    if (!decl || !ref) throw new Error('fixture');
    expect(usageTargetOf(CODE, decl)).toEqual({ nodeId: 'Lcom/a/Outer;->count:I', name: 'count', kind: 'field' });
    expect(usageTargetOf(CODE, ref)?.nodeId).toBe('Lcom/a/Outer;->count:I');
  });
  it('has nothing for a package or a keyword', () => {
    const pkg = ANNOTATIONS[0];
    const sup = ANNOTATIONS[5];
    if (!pkg || !sup) throw new Error('fixture');
    expect(usageTargetOf(CODE, pkg)).toBeNull();
    expect(usageTargetOf(CODE, sup)).toBeNull();
  });
});

describe('placesOf', () => {
  it('says where the odd names of a line are, whatever comes before it (S2-21)', () => {
    const code = '/*\n x \u00e9 */ String s = "\u00e9"; caf\u00e9(x);\ny(x);';
    const ann: CodeAnnotation[] = [
      [code.indexOf('(x)') + 1, code.indexOf('(x)') + 2, 'local', 'local:1', false],
      [code.lastIndexOf('x'), code.lastIndexOf('x') + 1, 'local', 'local:1', false],
    ];
    const [first, second] = placesOf(code, ann, 'local:1');
    expect(first?.oddNames?.map((r) => first.text.slice(r.start, r.end))).toEqual(['caf\u00e9']);
    expect(second && 'oddNames' in second).toBe(false);
  });

  it('lists each use with its line, its text and the name in it, declarations left out', () => {
    const places = placesOf(CODE, ANNOTATIONS, 'Lcom/a/Outer;->count:I');
    expect(places).toHaveLength(1);
    const [p] = places;
    if (!p) throw new Error('none');
    expect(CODE.slice(p.start, p.end)).toBe('count');
    expect(p.line).toBe(9);
    expect(p.text).toBe('this.count = MAX;');
    expect(p.text.slice(p.from, p.to)).toBe('count');
  });
  it('counts lines across several uses', () => {
    const code = 'a\n  x = 1;\n\n  y(x);';
    const ann: CodeAnnotation[] = [
      [4, 5, 'local', 'local:1', false],
      [16, 17, 'local', 'local:1', false],
    ];
    expect(placesOf(code, ann, 'local:1').map((p) => [p.line, p.text, p.text.slice(p.from, p.to)])).toEqual([
      [2, 'x = 1;', 'x'],
      [4, 'y(x);', 'x'],
    ]);
  });
});

/** Code and its annotations from markers: `«name|id»` declares, `‹name|id›` uses. */
function marked(lines: readonly string[]): { code: string; annotations: CodeAnnotation[] } {
  let code = '';
  const annotations: CodeAnnotation[] = [];
  const text = lines.join('\n');
  const re = /([«‹])([^|]+)\|([^»›]+)[»›]/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    code += text.slice(last, m.index);
    const name = m[2] ?? '';
    const id = m[3] ?? '';
    const kind = id.includes('->') ? (id.includes('(') ? 'method' : 'field') : 'class';
    annotations.push([code.length, code.length + name.length, kind, id, m[1] === '«']);
    code += name;
    last = m.index + m[0].length;
  }
  return { code: code + text.slice(last), annotations };
}

describe('enclosingJava (S2-09)', () => {
  const { code, annotations } = marked([
    'package a;',
    '',
    'import b.C;',
    '',
    'public class «A|La/A;» {',
    '    private int «f|La/A;->f:I»;',
    '',
    '    public void «m|La/A;->m()V»() {',
    '        if (true) {',
    '            run();',
    '',
    '        }',
    '    }',
    '',
    '    class «In|La/A$In;» {',
    '        void «k|La/A$In;->k()V»() {',
    '            new Runnable() {',
    '                public void «run|La/A$1;->run()V»() {',
    '                    x();',
    '                }',
    '            };',
    '        }',
    '    }',
    '}',
  ]);
  /** The member around the start of `text`, `shift` characters on. */
  const idAt = (text: string, shift = 0) =>
    enclosingJava(code, annotations, code.indexOf(text) + shift)?.[3] ?? null;

  it('is the member declared on the caret line', () => {
    expect(idAt('private')).toBe('La/A;->f:I');
    expect(idAt('public void m')).toBe('La/A;->m()V');
    expect(idAt('class A')).toBe('La/A;');
  });

  it('is the innermost body the caret is in, blank lines and closing braces included', () => {
    expect(idAt('run();')).toBe('La/A;->m()V');
    expect(idAt('run();\n', 'run();\n'.length)).toBe('La/A;->m()V'); // the blank line
    expect(idAt('    }\n\n    class')).toBe('La/A;->m()V');
    expect(idAt('x();')).toBe('La/A$1;->run()V');
    expect(idAt('};')).toBe('La/A$In;->k()V');
  });

  it('is the class between its members, and nothing before it', () => {
    expect(idAt('\n\n    class', 1)).toBe('La/A;'); // the blank line after m
    expect(idAt('import')).toBeNull();
    expect(idAt('package')).toBeNull();
  });
});

describe('enclosingSmali (S2-09)', () => {
  const { code, annotations } = marked([
    '###### Class a.A (a.A)',
    '.class public «La/A;|La/A;»',
    '.super Ljava/lang/Object;',
    '',
    '.field private «f|La/A;->f:I»:I',
    '',
    '.method public «m|La/A;->m()V»()V',
    '    .registers 1',
    '    return-void',
    '.end method',
    '',
    '###### Class a.A$In (a.A$In)',
    '.class «La/A$In;|La/A$In;»',
    '.method «k|La/A$In;->k()V»()V',
    '    return-void',
    '.end method',
  ]);
  const idAt = (text: string, shift = 0) =>
    enclosingSmali(code, annotations, code.indexOf(text) + shift)?.[3] ?? null;

  it('is the method around the caret, its .end method included', () => {
    expect(idAt('.registers')).toBe('La/A;->m()V');
    expect(idAt('.method public')).toBe('La/A;->m()V');
    expect(idAt('.end method')).toBe('La/A;->m()V');
  });

  it('is the field of the caret line, else the class whose block it is in', () => {
    expect(idAt('.field')).toBe('La/A;->f:I');
    expect(idAt('.super')).toBe('La/A;');
    expect(idAt('\n\n###### Class a.A$In', 1)).toBe('La/A;'); // the blank line after m
    expect(idAt('    return-void\n.end method\n')).toBe('La/A;->m()V');
    expect(enclosingSmali(code, annotations, code.lastIndexOf('return-void'))?.[3]).toBe(
      'La/A$In;->k()V',
    );
    expect(idAt('###### Class a.A (')).toBeNull();
  });
});

describe('smaliClassPath (S2-09)', () => {
  const decl = (id: string): CodeAnnotation => [0, 1, 'class', id, true];

  it('names each declared class by its part of the id', () => {
    const annotations = [decl('Lcom/a/Outer;'), decl('Lcom/a/Outer$Inner;')];
    expect(smaliClassPath(annotations, 'Lcom/a/Outer$Inner;')).toEqual(['Outer', 'Inner']);
    expect(smaliClassPath(annotations, 'Lcom/a/Outer;')).toEqual(['Outer']);
  });

  it('keeps a $ that declares nothing in the name, and reads the default package', () => {
    expect(smaliClassPath([decl('La$$b;')], 'La$$b;')).toEqual(['a$$b']);
    expect(smaliClassPath([decl('Lnv;')], 'Lnv;')).toEqual(['nv']);
  });
});

describe('viewOfTarget (S2-09)', () => {
  it('is a spot’s own view, Java by default; a definition fits both', () => {
    expect(viewOfTarget({ at: 3 })).toBe('java');
    expect(viewOfTarget({ at: 3, view: 'smali' })).toBe('smali');
    expect(viewOfTarget({ nodeId: 'La;', classId: 'La;', name: 'a' })).toBeNull();
    expect(viewOfTarget(null)).toBeNull();
  });
});

describe('declaredClasses (S2-09)', () => {
  const annotations: CodeAnnotation[] = [
    [0, 1, 'class', 'La/A;', true],
    [2, 3, 'class', 'La/A$In;', true],
    [4, 5, 'class', 'Lnv;', false],
  ];
  it('is what the Java declares; in smali, the top-level class alone', () => {
    expect(declaredClasses('java', 'La/A;', annotations)).toEqual(['La/A;', 'La/A$In;']);
    const smali: CodeAnnotation[] = [...annotations, [6, 7, 'class', 'Lnv;', true]];
    expect(declaredClasses('smali', 'La/A;', smali)).toEqual(['La/A;']);
  });
});

describe('resolvePlace', () => {
  const code = 'class A {\n    int key;\n    void f() {\n        key = 1;\n    }\n}\n';
  const place = { text: 'key = 1;', from: 0, to: 3 };
  const at = code.indexOf('key = 1');

  it('keeps the offset when the same line is there', () => {
    expect(resolvePlace(code, at, place)).toBe(at);
  });
  it('finds the nearest line with that text when the code moved', () => {
    const moved = `// a\n// b\n${code}${code}`;
    expect(resolvePlace(moved, at, place)).toBe(moved.indexOf('key = 1'));
    expect(resolvePlace(moved, moved.length, place)).toBe(moved.lastIndexOf('key = 1'));
  });
  it('does not take a longer line for the same one', () => {
    const other = 'key = 1; // x\n  key = 1;\n';
    expect(resolvePlace(other, 0, place)).toBe(other.lastIndexOf('key'));
  });
  it('takes a part of the line when the engine had cut it', () => {
    const long = `key${'x'.repeat(237)}`;
    const cut = { text: long, from: 0, to: 3 };
    expect(resolvePlace(`head ${long} tail`, 0, cut)).toBe(5);
  });
  it('falls back to the nearest occurrence of the match', () => {
    const changed = 'int key;\n\n\nreturn key;\n';
    expect(resolvePlace(changed, 0, place)).toBe(4);
    expect(resolvePlace(changed, changed.length, place)).toBe(changed.lastIndexOf('key'));
  });
  it('else keeps the offset, inside the code', () => {
    expect(resolvePlace('abc', 2, place)).toBe(2);
    expect(resolvePlace('abc', 99, place)).toBe(3);
  });
});

/** As jadx writes an annotated package: a line break first. The walks up it never ended (#169). */
describe('the name of a package-info (#201)', () => {
  const id = 'Lcom/a/package-info;';
  const code = 'package com.a;\n';
  const declared: CodeAnnotation = [0, 7, 'class', id, true];

  it('is its own, and not the keyword jadx declares it on', () => {
    expect(classPath(code, [declared], id)).toEqual(['package-info']);
    expect(writtenName(code, { from: 0, to: 7 }, id)).toBe('package-info');
    expect(classAt(code, [declared], 3, 'java')).toMatchObject({ classId: id, name: 'package-info' });
    expect(classAt(code, [declared], 14, 'java')).toMatchObject({ classId: id, name: 'package-info' });
  });

  it('cannot be changed there', () => {
    expect(renameTargetOf(code, declared)).toBeNull();
  });
});

describe('a package-info', () => {
  const code = '\n@Marked\npackage com.a;\n';
  const at = code.indexOf('com.a');
  const annotations: CodeAnnotation[] = [[at, at + 5, 'class', 'Lcom/a/package-info;', true]];

  it('holds no method, wherever the caret is', () => {
    for (let pos = 0; pos <= code.length; pos++) {
      expect(methodAt(code, annotations, pos, 'java')).toBeNull();
      expect(methodAt(code, annotations, pos, 'smali')).toBeNull();
    }
  });

  it('is what the lines from its declaration on are in', () => {
    for (let pos = 0; pos < at - 'package '.length; pos++) {
      expect(enclosingJava(code, annotations, pos)).toBeNull();
      expect(enclosingSmali(code, annotations, pos)).toBeNull();
    }
    expect(enclosingJava(code, annotations, at)).toEqual(annotations[0]);
  });
});
