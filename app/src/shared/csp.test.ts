import { describe, expect, it } from 'vitest';
import { cspForHeader, cspForMeta } from './csp';

const directives = (policy: string) =>
  new Map(policy.split('; ').map((d) => [d.split(' ')[0], d.split(' ').slice(1).join(' ')]));

describe('content security policy', () => {
  it('allows nothing inline, no network and no frames in a build', () => {
    for (const policy of [cspForMeta('build'), cspForHeader()]) {
      expect(policy).not.toContain('unsafe-inline');
      expect(policy).not.toContain('unsafe-eval');
      const d = directives(policy);
      expect(d.get('default-src')).toBe("'none'");
      expect(d.get('connect-src')).toBe("'none'");
      expect(d.get('base-uri')).toBe("'none'");
      expect(d.get('form-action')).toBe("'none'");
    }
  });

  it('puts frame-ancestors in the header only (a <meta> policy ignores it)', () => {
    expect(directives(cspForHeader()).get('frame-ancestors')).toBe("'none'");
    expect(cspForMeta('build')).not.toContain('frame-ancestors');
    expect(cspForMeta('serve')).not.toContain('frame-ancestors');
  });

  it('opens development only to what Vite needs, on localhost', () => {
    const d = directives(cspForMeta('serve'));
    expect(d.get('connect-src')).toBe("'self' ws://localhost:*");
    expect(d.get('default-src')).toBe("'none'");
  });
});
