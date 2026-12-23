import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cspForHeader } from '@shared/csp';
import { appHeaders, contentType, resolveAppFile } from './app-files';

const root = '/opt/forja/out/renderer';

describe('resolveAppFile', () => {
  it('maps app URLs to files inside the renderer build', () => {
    expect(resolveAppFile('forja://app/index.html', root)).toBe(join(root, 'index.html'));
    expect(resolveAppFile('forja://app/', root)).toBe(join(root, 'index.html'));
    expect(resolveAppFile('forja://app/assets/index-abc.js', root)).toBe(
      join(root, 'assets/index-abc.js'),
    );
    expect(resolveAppFile('forja://app/index.html?x=1#y', root)).toBe(join(root, 'index.html'));
  });

  it('never leaves the build, however the path is written', () => {
    for (const url of [
      'forja://app/../package.json',
      'forja://app/%2e%2e/package.json',
      'forja://app/..%2fpackage.json',
      'forja://app/assets/..%2f..%2f..%2fetc/passwd',
      'forja://app/%2fetc/passwd',
      'forja://app/..%5c..%5cpackage.json',
      'forja://app/index.html%00.png',
      'forja://app/%E0%A4%A',
    ]) {
      const file = resolveAppFile(url, root);
      expect(file === null || file.startsWith(`${root}/`), url).toBe(true);
    }
    expect(resolveAppFile('forja://app/..%2f..%2fetc/passwd', root)).toBeNull();
    expect(resolveAppFile('forja://app/index.html%00.png', root)).toBeNull();
  });

  it('only answers the app scheme and host', () => {
    expect(resolveAppFile('forja://evil/index.html', root)).toBeNull();
    expect(resolveAppFile('file:///opt/forja/out/renderer/index.html', root)).toBeNull();
    expect(resolveAppFile('https://app/index.html', root)).toBeNull();
    expect(resolveAppFile('not a url', root)).toBeNull();
  });
});

describe('served files', () => {
  it('have a known content type or are not served', () => {
    expect(contentType('/x/index.html')).toBe('text/html; charset=utf-8');
    expect(contentType('/x/a.JS')).toBe('text/javascript; charset=utf-8');
    expect(contentType('/x/f.woff2')).toBe('font/woff2');
    expect(contentType('/x/f.ttf')).toBe('font/ttf');
    expect(contentType('/x/README')).toBeNull();
    expect(contentType('/x/a.exe')).toBeNull();
  });

  it('carry the strict CSP and no-sniff headers', () => {
    const headers = appHeaders('text/html; charset=utf-8');
    expect(headers['Content-Security-Policy']).toBe(cspForHeader());
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Referrer-Policy']).toBe('no-referrer');
  });
});
