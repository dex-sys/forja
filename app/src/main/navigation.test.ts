import { describe, expect, it } from 'vitest';
import { isAppUrl } from './navigation';

describe('isAppUrl', () => {
  const prod = 'file:///opt/forja/resources/app/out/renderer/index.html';
  const dev = 'http://localhost:5173/';

  it('accepts the app document itself, with or without a fragment', () => {
    expect(isAppUrl(prod, prod)).toBe(true);
    expect(isAppUrl(`${prod}#/class/Lcom/a;`, prod)).toBe(true);
    expect(isAppUrl('http://localhost:5173/src/main.tsx', dev)).toBe(true);
  });

  it('rejects any other origin or file', () => {
    expect(isAppUrl('https://example.com/', prod)).toBe(false);
    expect(isAppUrl('file:///etc/passwd', prod)).toBe(false);
    expect(isAppUrl('http://localhost:8080/', dev)).toBe(false);
    expect(isAppUrl('file:///opt/forja/resources/app/out/renderer/index.html', dev)).toBe(false);
    expect(isAppUrl('javascript:alert(1)', prod)).toBe(false);
    expect(isAppUrl('data:text/html,<p>x</p>', prod)).toBe(false);
    expect(isAppUrl('not a url', prod)).toBe(false);
  });
});
