import { describe, expect, it } from 'vitest';
import { APP_ENTRY } from './app-files';
import { isAppUrl } from './navigation';

describe('isAppUrl', () => {
  const prod = APP_ENTRY;
  const dev = 'http://localhost:5173/';

  it('accepts the app itself, with or without a path or fragment', () => {
    expect(isAppUrl(prod, prod)).toBe(true);
    expect(isAppUrl('forja://app/index.html#/class/Lcom/a;', prod)).toBe(true);
    expect(isAppUrl('forja://app/assets/index.js', prod)).toBe(true);
    expect(isAppUrl('http://localhost:5173/src/main.tsx', dev)).toBe(true);
  });

  it('rejects any other origin, scheme or host', () => {
    expect(isAppUrl('https://example.com/', prod)).toBe(false);
    expect(isAppUrl('forja://other/index.html', prod)).toBe(false);
    expect(isAppUrl('file:///etc/passwd', prod)).toBe(false);
    expect(isAppUrl('file:///opt/forja/resources/app/out/renderer/index.html', prod)).toBe(false);
    expect(isAppUrl('http://localhost:8080/', dev)).toBe(false);
    expect(isAppUrl(prod, dev)).toBe(false);
    expect(isAppUrl('javascript:alert(1)', prod)).toBe(false);
    expect(isAppUrl('data:text/html,<p>x</p>', prod)).toBe(false);
    expect(isAppUrl('not a url', prod)).toBe(false);
  });
});
