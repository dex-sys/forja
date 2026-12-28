// The TypeScript protocol mirrors the Java one by hand. These tests read the Java sources
// and fail as soon as both sides disagree on a constant.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COMMENTS_LEVELS,
  ErrorCodes,
  formatProtocolVersion,
  Methods,
  NodeIdPrefixes,
  NodeKind,
  OpenPhase,
  PROTOCOL_VERSION,
  ResourceType,
  TRACE_MAX,
} from './protocol';
import { MAX_CODE_POINTS, MAX_SYMBOL_QUERY } from './code';
import { DEFAULT_SETTINGS } from './settings';
import { MAX_FILTER_QUERY } from './tree';

const JAVA = resolve(__dirname, '../../../engine/protocol/src/main/java/forja/protocol');
const java = (file: string) => readFileSync(resolve(JAVA, file), 'utf8');

function javaConstants(source: string, type: 'int' | 'String'): Map<string, string> {
  const re = new RegExp(String.raw`public static final ${type} (\w+) = ("[^"]*"|-?\d+);`, 'g');
  return new Map([...source.matchAll(re)].map((m) => [m[1] ?? '', (m[2] ?? '').replace(/"/g, '')]));
}

const camel = (snake: string) =>
  snake.toLowerCase().replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase());

describe('protocol mirror (TypeScript ↔ Java)', () => {
  it('has the same current version', () => {
    const m = /CURRENT = new ProtocolVersion\((\d+), (\d+)\)/.exec(java('ProtocolVersion.java'));
    expect(m).not.toBeNull();
    expect(formatProtocolVersion(PROTOCOL_VERSION)).toBe(`${m?.[1] ?? ''}.${m?.[2] ?? ''}`);
  });

  it('has the same error codes', () => {
    const fromJava = javaConstants(java('ErrorCodes.java'), 'int');
    expect(fromJava.size).toBeGreaterThan(0);
    const pascal = (s: string) => camel(s).replace(/^./, (c) => c.toUpperCase());
    expect(Object.fromEntries([...fromJava].map(([k, v]) => [pascal(k), Number(v)]))).toEqual(
      ErrorCodes,
    );
  });

  it.each([
    ['Methods.java', Methods],
    ['NodeKind.java', NodeKind],
    ['OpenPhase.java', OpenPhase],
    ['NodeIds.java', NodeIdPrefixes],
    ['ResourceType.java', ResourceType],
  ])('has the same string constants as %s', (file, mirror) => {
    const fromJava = javaConstants(java(file), 'String');
    expect(fromJava.size).toBeGreaterThan(0);
    expect(Object.fromEntries([...fromJava].map(([k, v]) => [camel(k), v]))).toEqual(mirror);
  });

  it('has the same jadx options, levels and defaults (S3-07)', () => {
    const source = java('JadxOptions.java');
    const levels = /COMMENTS_LEVELS =\s*Set\.of\(([^)]*)\)/.exec(source)?.[1] ?? '';
    expect([...levels.matchAll(/"(\w+)"/g)].map((m) => m[1])).toEqual([...COMMENTS_LEVELS]);
    const defaults = /DEFAULTS =\s*new JadxOptions\((\w+), "(\w+)", (\w+)\)/.exec(source);
    const { deobfuscation, commentsLevel, showInconsistentCode } = DEFAULT_SETTINGS.jadx;
    expect(defaults?.slice(1)).toEqual([
      String(deobfuscation),
      commentsLevel,
      String(showInconsistentCode),
    ]);
  });

  it('caps the symbol search like the engine', () => {
    const server = resolve(__dirname, '../../../engine/server/src/main/java/forja/server');
    const source = readFileSync(resolve(server, 'ProjectService.java'), 'utf8');
    expect(/MAX_SYMBOL_QUERY = (\d+);/.exec(source)?.[1]).toBe(String(MAX_SYMBOL_QUERY));
  });

  it('caps the functions of a trace like the engine', () => {
    const server = resolve(__dirname, '../../../engine/server/src/main/java/forja/server');
    const source = readFileSync(resolve(server, 'ProjectService.java'), 'utf8');
    const max = /MAX_TRACE_LIMIT = ([\d_]+);/.exec(source)?.[1];
    expect(max?.replace(/_/g, '')).toBe(String(TRACE_MAX));
  });

  it('caps a request of character names like the engine', () => {
    const server = resolve(__dirname, '../../../engine/server/src/main/java/forja/server');
    const source = readFileSync(resolve(server, 'TextService.java'), 'utf8');
    expect(/MAX_CODE_POINTS = (\d+);/.exec(source)?.[1]).toBe(String(MAX_CODE_POINTS));
  });

  it('caps the tree filter like the engine', () => {
    const server = resolve(__dirname, '../../../engine/server/src/main/java/forja/server');
    const source = readFileSync(resolve(server, 'ProjectService.java'), 'utf8');
    expect(/MAX_FILTER_QUERY = (\d+);/.exec(source)?.[1]).toBe(String(MAX_FILTER_QUERY));
  });
});
