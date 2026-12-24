import type { AnnotationKind, CodeAnnotation } from '@shared/protocol';
import { describe, expect, it } from 'vitest';
import { classAt, methodAt } from './code-model';

/** The annotation of the `nth` time `name` is written after `before`. */
function note(
  code: string,
  before: string,
  name: string,
  kind: AnnotationKind,
  nodeId: string,
  declaration = true,
): CodeAnnotation {
  const at = code.indexOf(before + name);
  if (at < 0) throw new Error(`No ${before}${name}`);
  return [at + before.length, at + before.length + name.length, kind, nodeId, declaration];
}

const JAVA = `package a;

public class Outer {
    private Runnable field = () -> {
        go(0);
    };

    static {
        go(1);
    }

    @Deprecated
    public void first(int i) {
        if (i > 0) {
            go(i);

        }
        new Object() {
            int inner = 2;

            public void inside() {
                go(3);
            }
        };
    }

    public class Inner {
        int other = 4;
    }
}
`;
const JAVA_NOTES = [
  note(JAVA, 'class ', 'Outer', 'class', 'La/Outer;'),
  note(JAVA, 'Runnable ', 'field', 'field', 'La/Outer;->field:Ljava/lang/Runnable;'),
  note(JAVA, 'void ', 'first', 'method', 'La/Outer;->first(I)V'),
  note(JAVA, 'new ', 'Object', 'class', 'La/Outer$1;'),
  note(JAVA, 'int ', 'inner', 'field', 'La/Outer$1;->inner:I'),
  note(JAVA, 'void ', 'inside', 'method', 'La/Outer$1;->inside()V'),
  note(JAVA, 'go(3);\n            }\n        };\n    }\n\n    public class ', 'Inner', 'class', 'La/Outer$Inner;'),
  note(JAVA, 'int ', 'other', 'field', 'La/Outer$Inner;->other:I'),
].sort((a, b) => a[0] - b[0]);

/** The method at the start of what `text` says, or null. */
const java = (text: string) =>
  methodAt(JAVA, JAVA_NOTES, JAVA.indexOf(text), 'java')?.nodeId ?? null;

describe('the method of a flow graph, in Java', () => {
  it('is the one whose body the place is in', () => {
    for (const text of ['if (i > 0)', 'go(i)', '}\n        new', 'new Object']) {
      expect(java(text), text).toBe('La/Outer;->first(I)V');
    }
    // The closing brace of the method, and a blank line in it.
    expect(java('}\n\n    public class')).toBe('La/Outer;->first(I)V');
    expect(java('\n        }\n        new')).toBe('La/Outer;->first(I)V');
    // Its own declaration line, anywhere in it.
    expect(java('public void first')).toBe('La/Outer;->first(I)V');
  });

  it('is an anonymous class’s own inside one, else the one around', () => {
    expect(java('go(3)')).toBe('La/Outer$1;->inside()V');
    expect(java('int inner')).toBe('La/Outer;->first(I)V');
  });

  it('is none in fields, class headers, static blocks and imports', () => {
    for (const text of ['go(0)', 'go(1)', 'int other', 'class Inner', 'class Outer', 'package', 'private Runnable']) {
      expect(java(text), text).toBeNull();
    }
  });

  it('is none in the field of a class declared inside a method', () => {
    const code = `class B {\n    void run() {\n        class Local {\n            int x;\n        }\n    }\n}\n`;
    const notes = [
      note(code, 'class ', 'B', 'class', 'La/B;'),
      note(code, 'void ', 'run', 'method', 'La/B;->run()V'),
      note(code, 'class ', 'Local', 'class', 'La/B$1Local;'),
    ].sort((a, b) => a[0] - b[0]);
    expect(methodAt(code, notes, code.indexOf('int x'), 'java')).toBeNull();
  });

  it('is the one named under the place, wherever that is', () => {
    const code = `class B {\n    int x = make(1);\n\n    void run() {\n        this.other();\n    }\n}\n`;
    const notes = [
      note(code, 'class ', 'B', 'class', 'La/B;'),
      note(code, '= ', 'make', 'method', 'La/C;->make(I)I', false),
      note(code, 'void ', 'run', 'method', 'La/B;->run()V'),
      note(code, 'this.', 'other', 'method', 'La/B;->other()V', false),
    ];
    const at = (text: string) => methodAt(code, notes, code.indexOf(text) + 1, 'java');
    expect(at('make')).toEqual({ nodeId: 'La/C;->make(I)I', name: 'make', owner: 'C', inside: false });
    // The call, not the method around it; its class by the name the code declares it with.
    expect(at('other')).toEqual({ nodeId: 'La/B;->other()V', name: 'other', owner: 'B', inside: false });
    expect(at('this')).toEqual({ nodeId: 'La/B;->run()V', name: 'run', owner: 'B', inside: true });
    expect(at('run')?.inside).toBe(true);
  });

  it('names a call of this(…) by its class', () => {
    const code = `class B {\n    B() {\n        this(1);\n    }\n}\n`;
    const notes = [note(code, '        ', 'this', 'method', 'La/B;-><init>(I)V', false)];
    expect(methodAt(code, notes, code.indexOf('this') + 1, 'java')?.name).toBe('B');
  });
});

const SMALI = `.class public La/B;

.field x:I

.method static constructor <clinit>()V
    return-void
.end method

.method run()V
    .registers 1
    return-void
.end method

# a comment between
`;
const SMALI_NOTES = [
  note(SMALI, 'public ', 'La/B;', 'class', 'La/B;'),
  note(SMALI, '.field ', 'x', 'field', 'La/B;->x:I'),
  note(SMALI, 'constructor ', '<clinit>', 'method', 'La/B;-><clinit>()V'),
  note(SMALI, '.method ', 'run', 'method', 'La/B;->run()V'),
];
const smali = (text: string) =>
  methodAt(SMALI, SMALI_NOTES, SMALI.indexOf(text), 'smali')?.nodeId ?? null;

describe('the method of a flow graph, in smali', () => {
  it('is the .method above, unless its end comes first', () => {
    expect(smali('.registers')).toBe('La/B;->run()V');
    expect(smali('.end method\n\n# a')).toBe('La/B;->run()V');
    expect(smali('# a comment')).toBeNull();
    expect(smali('.field')).toBeNull();
    expect(smali('.class')).toBeNull();
  });

  it('takes a static initialiser', () => {
    expect(smali('return-void')).toBe('La/B;-><clinit>()V');
  });

  it('is none in a text file', () => {
    expect(methodAt(SMALI, SMALI_NOTES, SMALI.indexOf('.registers'), 'xml')).toBeNull();
  });
});

describe('the class a calls graph is shown of (S2-18)', () => {
  const at = (text: string, skip = 0) =>
    classAt(JAVA, JAVA_NOTES, JAVA.indexOf(text) + skip, 'java');

  it('is the one the caret is in, with its method to start in', () => {
    expect(at('go(i)')).toEqual({
      classId: 'La/Outer;',
      name: 'Outer',
      method: 'La/Outer;->first(I)V',
    });
    expect(at('go(3)')).toEqual({
      classId: 'La/Outer$1;',
      name: 'Object',
      method: 'La/Outer$1;->inside()V',
    });
    // Outside every method, only the class; and a field's initializer is none.
    expect(at('other = 4')).toMatchObject({ classId: 'La/Outer$Inner;', method: null });
    expect(at('go(0)')).toMatchObject({ classId: 'La/Outer;', method: null });
  });

  it('is the one named under it, without the place the name is at', () => {
    const code = `class A {
    void m() {
        Other x = new Other();
    }
}
`;
    const notes = [
      note(code, 'class ', 'A', 'class', 'La/A;'),
      note(code, 'void ', 'm', 'method', 'La/A;->m()V'),
      note(code, '        ', 'Other', 'class', 'La/Other;', false),
      note(code, 'new ', 'Other', 'method', 'La/Other;-><init>()V', false),
    ];
    for (const offset of [code.indexOf('Other x'), code.indexOf('Other()')]) {
      expect(classAt(code, notes, offset, 'java')).toEqual({
        classId: 'La/Other;',
        name: 'Other',
        method: null,
      });
    }
  });

  it('is the one of the file above its first line and below its last', () => {
    // Where the caret is when a class is opened.
    const outer = { classId: 'La/Outer;', name: 'Outer', method: null };
    expect(at('package')).toEqual(outer);
    expect(classAt(JAVA, JAVA_NOTES, JAVA.length, 'java')).toEqual(outer);
    expect(classAt('package a;\n', [], 0, 'java')).toBeNull();
  });

  it('is read in the smali too, and nowhere else', () => {
    const smali = classAt(SMALI, SMALI_NOTES, SMALI.indexOf('.registers'), 'smali');
    expect(smali?.method?.startsWith(`${smali.classId}->`)).toBe(true);
    expect(classAt(JAVA, JAVA_NOTES, JAVA.indexOf('go(i)'), 'xml')).toBeNull();
  });
});
