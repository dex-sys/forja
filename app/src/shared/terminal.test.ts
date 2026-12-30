import { describe, expect, it } from 'vitest';
import { argumentsOf, declaredIn, jsonOf, wantedName } from './terminal';

describe('what is written in the terminal', () => {
  it.each([
    ['', null],
    ['1 + ', null],
    ['Pro', { path: [], start: 'Pro' }],
    ['Process.', { path: ['Process'], start: '' }],
    ['f(a.b.c', { path: ['a', 'b'], start: 'c' }],
    ['a?.b', { path: ['a'], start: 'b' }],
    ['ñ.$x', { path: ['ñ'], start: '$x' }],
    ['f().', null],
    ['f().a', null],
    ['f().a.b', null],
    ['a[0].b', null],
    ['"x".len', null],
    ['1.', null],
    ['1.a', null],
    ['...rest', { path: [], start: 'rest' }],
  ])('completes only names: %j', (before, wanted) => {
    expect(wantedName(before)).toEqual(wanted);
  });

  it('completes after a long text at once', () => {
    const before = `const k = "${'a'.repeat(190_000)}"; Proc`;
    const from = performance.now();
    expect(wantedName(before)).toEqual({ path: [], start: 'Proc' });
    expect(wantedName('a'.repeat(190_000))).toBeNull();
    expect(performance.now() - from).toBeLessThan(500);
  });

  it('knows what is declared outside of everything', () => {
    const source = `const a = 1;\nlet $b;\n  var inside;\nasync function c() {\n  let d;\n}\nfunction* e() {}\nclass F {}\nx = 1`;
    expect(declaredIn(source)).toEqual(['a', '$b', 'c', 'e', 'F']);
  });

  it('reads the arguments as JSON', () => {
    expect(argumentsOf('')).toEqual({ value: [] });
    expect(argumentsOf('"a", {"b": [1, null]}')).toEqual({ value: ['a', { b: [1, null] }] });
    expect(argumentsOf('a')).toHaveProperty('refused');
    expect(jsonOf('null')).toEqual({ value: null });
    expect(jsonOf('')).toHaveProperty('refused');
  });
});
