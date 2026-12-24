import { describe, expect, it } from 'vitest';
import { strings } from './strings';

describe('the texts', () => {
  it('count one class as one', () => {
    for (const { classes } of [strings.workbench, strings.welcome]) {
      expect(classes(1, '1')).toBe('1 class');
      expect(classes(12_345, '12,345')).toBe('12,345 classes');
    }
  });
});
