import { describe, expect, it } from 'vitest';
import { APP_ENTRY } from './app-files';
import { isTrustedSender, noArgs } from './ipc-guards';

describe('IPC guards', () => {
  it('trusts only the app document in the top frame', () => {
    expect(isTrustedSender({ url: APP_ENTRY, parent: null }, APP_ENTRY)).toBe(true);
    expect(isTrustedSender({ url: 'forja://app/index.html#x', parent: null }, APP_ENTRY)).toBe(
      true,
    );
    expect(isTrustedSender({ url: APP_ENTRY, parent: {} }, APP_ENTRY)).toBe(false);
    expect(isTrustedSender({ url: 'https://example.com/', parent: null }, APP_ENTRY)).toBe(false);
    expect(isTrustedSender(null, APP_ENTRY)).toBe(false);
    expect(isTrustedSender(undefined, APP_ENTRY)).toBe(false);
  });

  it('rejects arguments on channels that take none', () => {
    expect(noArgs([])).toEqual([]);
    expect(() => noArgs(['/etc/passwd'])).toThrow('Expected no arguments');
  });
});
