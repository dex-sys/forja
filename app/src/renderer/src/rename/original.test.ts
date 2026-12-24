import { describe, expect, it } from 'vitest';
import { originalName } from './original';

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
