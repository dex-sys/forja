import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { EngineUnavailableError } from './engine-process';
import { automaticMb, engineCommand, heapMb, memoryChoices, type LocateOptions } from './locate';

const GB = 2 ** 30;

function devTree(): string {
  const root = mkdtempSync(join(tmpdir(), 'forja-locate-'));
  const lib = join(root, 'engine/server/build/install/forja-engine/lib');
  mkdirSync(lib, { recursive: true });
  for (const jar of ['server.jar', 'lsp4j.jar', 'notes.txt']) writeFileSync(join(lib, jar), '');
  mkdirSync(join(root, 'app'));
  return root;
}

const base = (root: string): LocateOptions => ({
  isPackaged: false,
  appPath: join(root, 'app'),
  resourcesPath: '/unused',
  env: {},
  heapMb: 4096,
});

describe('engineCommand', () => {
  it('uses the Gradle install in development, sorted jars only', () => {
    const root = devTree();
    const cmd = engineCommand(base(root));
    const lib = join(root, 'engine/server/build/install/forja-engine/lib');

    expect(cmd.command).toBe('java');
    expect(cmd.args.slice(0, 2)).toEqual(['-Xlog:disable', '-Xlog:all=warning:stderr']);
    expect(cmd.args.at(-1)).toBe('forja.server.Main');
    expect(cmd.args[cmd.args.indexOf('-cp') + 1]).toBe(
      [join(lib, 'lsp4j.jar'), join(lib, 'server.jar')].join(':'),
    );
  });

  it('has the engine end, saying so on stderr, when it runs out of memory', () => {
    const root = devTree();
    const args = engineCommand(base(root)).args;
    expect(args).toContain('-XX:+ExitOnOutOfMemoryError');
    // Without it the JVM writes that line to stdout, the JSON-RPC channel.
    expect(args).toContain('-XX:+DisplayVMOutputToStderr');
  });

  it('gives the engine the heap it is told', () => {
    const root = devTree();
    expect(engineCommand(base(root)).args).toContain('-Xmx4096m');
    expect(engineCommand({ ...base(root), heapMb: 6144 }).args).toContain('-Xmx6144m');
  });

  it('by itself, caps the heap at min(50 % of RAM, 4 GB)', () => {
    expect(automaticMb(16 * GB)).toBe(4096);
    expect(automaticMb(6 * GB)).toBe(3072);
    expect(heapMb(null, 6 * GB)).toBe(3072);
  });

  it('takes the memory chosen in Settings, up to 75 % of RAM (S3-07)', () => {
    expect(memoryChoices(16 * GB)).toEqual([1, 2, 4, 6, 8, 12]);
    expect(memoryChoices(8 * GB)).toEqual([1, 2, 4, 6]);
    expect(memoryChoices(64 * GB)).toEqual([1, 2, 4, 6, 8, 12, 16]);
    expect(heapMb(6, 16 * GB)).toBe(6144);
    // From a file of a larger computer: as if not chosen.
    expect(heapMb(16, 8 * GB)).toBe(4096);
  });

  it('honours FORJA_JAVA, then JAVA_HOME', () => {
    const root = devTree();
    const env = { JAVA_HOME: '/opt/jdk' };
    expect(engineCommand({ ...base(root), env }).command).toBe('/opt/jdk/bin/java');
    expect(engineCommand({ ...base(root), env: { ...env, FORJA_JAVA: '/x/java' } }).command).toBe(
      '/x/java',
    );
  });

  it('packaged, runs the bundled JRE and its jars, whatever JAVA_HOME says', () => {
    const resources = mkdtempSync(join(tmpdir(), 'forja-resources-'));
    mkdirSync(join(resources, 'engine/lib'), { recursive: true });
    writeFileSync(join(resources, 'engine/lib/server.jar'), '');
    const packaged = { ...base('/unused'), isPackaged: true, resourcesPath: resources };
    const cmd = engineCommand({ ...packaged, env: { JAVA_HOME: '/opt/old-jdk' } });

    expect(cmd.command).toBe(join(resources, 'engine/jre/bin/java'));
    expect(cmd.args[cmd.args.indexOf('-cp') + 1]).toBe(join(resources, 'engine/lib/server.jar'));
    expect(engineCommand({ ...packaged, env: { FORJA_JAVA: '/x/java' } }).command).toBe('/x/java');
  });

  it('packaged, leaves out the options meant for other Java programs', () => {
    const resources = mkdtempSync(join(tmpdir(), 'forja-resources-'));
    mkdirSync(join(resources, 'engine/lib'), { recursive: true });
    writeFileSync(join(resources, 'engine/lib/server.jar'), '');
    const env = {
      HOME: '/h',
      JAVA_TOOL_OPTIONS: '-agentlib:jdwp=transport=dt_socket',
      _JAVA_OPTIONS: '-Xmx512m',
      JDK_JAVA_OPTIONS: '-XX:+UseConcMarkSweepGC',
    };
    const packaged = { ...base('/unused'), isPackaged: true, resourcesPath: resources };
    expect(engineCommand({ ...packaged, env }).env).toEqual({ HOME: '/h', LC_ALL: 'C.UTF-8' });
    // A Java of the person's choice comes with their options.
    const theirs = { ...env, FORJA_JAVA: '/x/java' };
    expect(engineCommand({ ...packaged, env: theirs }).env).toMatchObject(theirs);
    expect(engineCommand({ ...base(devTree()), env }).env).toMatchObject(env);
  });

  it('gives the engine its folder for temporary files', () => {
    const root = devTree();
    const cmd = engineCommand({ ...base(root), newTempDir: () => '/tmp/forja engine é' });
    expect(cmd.tempDir).toBe('/tmp/forja engine é');
    expect(cmd.args).toContain('-Djava.io.tmpdir=/tmp/forja engine é');
    expect(engineCommand(base(root)).args.join(' ')).not.toContain('tmpdir');
    // With no engine to start, none is made: nobody would delete it.
    const newTempDir = vi.fn(() => '/x');
    const empty = mkdtempSync(join(tmpdir(), 'forja-empty-'));
    expect(() => engineCommand({ ...base(empty), newTempDir })).toThrow(EngineUnavailableError);
    expect(newTempDir).not.toHaveBeenCalled();
  });

  it('starts the engine in a UTF-8 locale, whatever the system has', () => {
    const root = devTree();
    for (const env of [{}, { LANG: 'es_ES.UTF-8' }, { LANG: 'es_ES.UTF-8', LC_ALL: 'POSIX' }]) {
      expect(engineCommand({ ...base(root), env: { HOME: '/h', ...env } }).env).toEqual({
        HOME: '/h',
        ...env,
        LC_ALL: 'C.UTF-8',
      });
    }
  });

  it('explains how to build the engine when it is missing', () => {
    const root = mkdtempSync(join(tmpdir(), 'forja-empty-'));
    expect(() => engineCommand(base(root))).toThrow(EngineUnavailableError);
    expect(() => engineCommand(base(root))).toThrow('./gradlew :server:installDist');
  });
});
