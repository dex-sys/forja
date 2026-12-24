import { describe, expect, it } from 'vitest';
import { isRenamed, originalName, renameKindOf } from './original';

describe('the name a symbol has in the APK', () => {
  it.each([
    ['Lcom/foo/Greeter;', 'Greeter'],
    ['Lcom/foo/Lock;', 'Lock'],
    ['La;', 'a'],
    ['LL;', 'L'],
    ['Lcom/foo/Outer$Link;', 'Link'],
    ['Lcom/foo/Lock;->Lap:I', 'Lap'],
    ['Lcom/foo/Lock;->open(Ljava/lang/String;)V', 'open'],
  ])('%s is %s', (node, name) => {
    expect(originalName(node)).toBe(name);
  });

  it('is not known for a variable', () => {
    expect(originalName('Lcom/foo/Lock;->open(I)V#arg:0')).toBeNull();
  });
});

describe('whether there is a name of the user to take back', () => {
  const renamed = new Map([['La;->f(I)V', 'log']]);

  it('is so for what was renamed and the methods of its family, after a reopen too', () => {
    expect(isRenamed(renamed, 'La;->f(I)V', 'log')).toBe(true);
    expect(isRenamed(renamed, 'Lb;->f(I)V', 'log')).toBe(true);
  });

  it('is not so for a name that only differs from the APK’s', () => {
    expect(isRenamed(renamed, 'Lb;->f(I)V', 'm0f')).toBe(false);
    expect(isRenamed(renamed, 'Lb;->f(J)V', 'log')).toBe(false);
    expect(isRenamed(renamed, 'Lb;', 'C1234b')).toBe(false);
  });
});

describe('what a row of the tree is renamed as', () => {
  it('keeps members as members: a constant may be called `record`', () => {
    expect(renameKindOf('constant')).toBe('field');
    expect(renameKindOf('field')).toBe('field');
    expect(renameKindOf('method')).toBe('method');
    for (const kind of ['class', 'interface', 'enum', 'annotation', 'record'] as const) {
      expect(renameKindOf(kind)).toBe('class');
    }
  });
});
