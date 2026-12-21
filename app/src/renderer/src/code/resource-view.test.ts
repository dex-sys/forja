import { describe, expect, it } from 'vitest';
import { enlargement, resourcePath } from './ResourceView';

describe('enlargement (S2-10)', () => {
  it('enlarges small images by a whole factor, up to 128 px on the longer side', () => {
    expect(enlargement(48, 48)).toBe(2);
    expect(enlargement(24, 12)).toBe(5);
    expect(enlargement(16, 16)).toBe(8);
  });
  it('never more than 8×, and never shrinks', () => {
    expect(enlargement(1, 1)).toBe(8);
    expect(enlargement(128, 128)).toBe(1);
    expect(enlargement(4000, 30)).toBe(1);
    expect(enlargement(0, 0)).toBe(1);
  });
});

describe('resourcePath', () => {
  it('is the path in the APK, from the id', () => {
    const node = { id: 'res:res/layout/main.xml', kind: 'file', name: 'main.xml', hasChildren: false } as const;
    expect(resourcePath(node)).toBe('res/layout/main.xml');
  });
});
