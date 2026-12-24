import type { ClassCodeResult, CodeAnnotation } from '@shared/protocol';
import { describe, expect, it } from 'vitest';
import { keptFor } from './useClassCode';

const declared = (id: string): CodeAnnotation => [0, 1, 'class', id, true] as unknown as CodeAnnotation;
const outer: ClassCodeResult = {
  classId: 'Lp/Outer;',
  code: 'class Outer { class Inner {} }',
  annotations: [declared('Lp/Outer;'), declared('Lp/Outer$Inner;')],
};

describe('the code kept for when the engine is stopped', () => {
  const kept = new Map([['java Lp/Outer;', outer]]);

  it('has the classes inside the one that was seen', () => {
    expect(keptFor(kept, 'java', 'Lp/Outer;')).toBe(outer);
    expect(keptFor(kept, 'java', 'Lp/Outer$Inner;')).toBe(outer);
  });

  it('is not of another view, of a class it does not declare, nor of one named alike', () => {
    expect(keptFor(kept, 'smali', 'Lp/Outer$Inner;')).toBeUndefined();
    expect(keptFor(kept, 'java', 'Lp/Outer$Gone;')).toBeUndefined();
    expect(keptFor(kept, 'java', 'Lp/OuterInner;')).toBeUndefined();
  });
});
