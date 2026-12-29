import { describe, expect, it } from 'vitest';
import { isScriptFile } from '@shared/project-file';
import { difference } from './difference';
import type { ScriptItem } from './scripts-store';
import { fileOf, hookFile, tagOf, takesHook, whyRefused } from './scripts-view';

const item = (state: object, over: Partial<ScriptItem> = {}): ScriptItem => ({
  state: {
    id: 'a',
    file: 'a.js',
    enabled: true,
    createdAt: '',
    text: '',
    stamp: { mtimeMs: 1, size: 0 },
    approved: true,
    ...state,
  },
  draft: null,
  conflict: false,
  failed: null,
  ...over,
});
const gone = (problem: string) => {
  const { state } = item({});
  const { id, file, enabled, createdAt } = state;
  return { ...item({}), state: { id, file, enabled, createdAt, problem } as ScriptItem['state'] };
};

describe('what a script says of itself', () => {
  it('is the most pressing thing', () => {
    expect(tagOf(item({}))).toBeNull();
    expect(tagOf(item({ enabled: false }))).toBe('off');
    expect(tagOf(item({ enabled: false, approved: false }))).toBe('review');
    expect(tagOf(item({ approved: false }, { conflict: true, draft: 'x' }))).toBe('conflict');
    expect(tagOf(gone('missing'))).toBe('missing');
    expect(tagOf(gone('link'))).toBe('wrong');
  });

  it('takes a hook where there is a text to add it to', () => {
    expect(takesHook(item({}))).toBe(true);
    expect(takesHook(item({}, { conflict: true, draft: 'x' }))).toBe(false);
    expect(takesHook(gone('missing'))).toBe(false);
  });

  it('says why not, with what the system said', () => {
    expect(whyRefused({ refused: 'failed', detail: 'No space.' })).toBe('No space.');
    expect(whyRefused({ refused: 'failed' })).toBe('It could not be written.');
    expect(whyRefused({ refused: 'taken' })).toBe('There is a script called so.');
  });
});

describe('the name of a script', () => {
  it('has its ending, typed or not', () => {
    expect(['login', ' login.js ', 'login.JS', 'a.b'].map(fileOf)).toEqual([
      'login.js',
      'login.js',
      'login.js',
      'a.b.js',
    ]);
  });

  it('comes from the method, whatever the APK calls it', () => {
    expect(hookFile('com.forja.login.PinCheck', 'isValid')).toBe('PinCheck-isValid.js');
    expect(hookFile('a.b$c', 'new')).toBe('c-new.js');
    for (const [name, method] of [
      ['../../x', '..'],
      ['a.\u202e', 'é/\\:*'],
      ['x'.repeat(5000), 'y'.repeat(5000)],
      ['a.', '$'],
      ['', ''],
    ] as const) {
      expect(isScriptFile(hookFile(name, method)), `${name}#${method}`).toBe(true);
    }
  });
});

describe('the difference of two texts', () => {
  it.each([
    ['', 'a'],
    ['a', ''],
    ['aaa', 'aa'],
    ['aa', 'aaa'],
    ['one two three', 'one 2 three'],
    ['abab', 'ab'],
  ])('turns %j into %j', (before, after) => {
    const change = difference(before, after);
    if (!change) throw new Error('No change');
    expect(before.slice(0, change.from) + change.insert + before.slice(change.to)).toBe(after);
  });

  it('is only what changed, or nothing', () => {
    expect(difference('same', 'same')).toBeNull();
    expect(difference('one two', 'one 2 two')).toEqual({ from: 4, to: 4, insert: '2 ' });
  });
});
