import { describe, expect, it } from 'vitest';
import { formatProtocolVersion, isCompatible, parseProtocolVersion } from './protocol';

describe('versión del protocolo', () => {
  it('interpreta y formatea ida y vuelta', () => {
    expect(parseProtocolVersion('2.13')).toEqual({ major: 2, minor: 13 });
    expect(formatProtocolVersion(parseProtocolVersion('0.1'))).toBe('0.1');
  });

  it.each(['', '1', '1.', '.1', '1.2.3', '01.2', 'a.b', '-1.0', '1.0 ', '999999.0'])(
    'rechaza %j como el motor',
    (text) => {
      expect(() => parseProtocolVersion(text)).toThrow(RangeError);
    },
  );

  it('solo es compatible dentro de la misma versión mayor', () => {
    const v = { major: 1, minor: 4 };
    expect(isCompatible(v, { major: 1, minor: 0 })).toBe(true);
    expect(isCompatible(v, { major: 1, minor: 9 })).toBe(true);
    expect(isCompatible(v, { major: 2, minor: 4 })).toBe(false);
  });
});
