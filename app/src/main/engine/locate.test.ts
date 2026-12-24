import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EngineUnavailableError } from './engine-process';
import { engineCommand, type LocateOptions } from './locate';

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
  totalMemoryBytes: 16 * GB,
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

  it('caps the heap at min(50 % of RAM, 4 GB)', () => {
    const root = devTree();
    expect(engineCommand(base(root)).args).toContain('-Xmx4096m');
    expect(engineCommand({ ...base(root), totalMemoryBytes: 6 * GB }).args).toContain('-Xmx3072m');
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

  it('starts the engine in a UTF-8 locale when the system has none, and leaves one that is', () => {
    const root = devTree();
    const envOf = (env: NodeJS.ProcessEnv) => engineCommand({ ...base(root), env }).env;
    for (const env of [
      {},
      { LANG: 'C' },
      { LANG: 'es_ES.ISO-8859-1' },
      { LANG: 'es_ES.UTF-8', LC_ALL: 'POSIX' },
      { LANG: 'es_ES.UTF-8', LC_CTYPE: 'C' },
    ]) {
      expect(envOf({ HOME: '/h', ...env }), JSON.stringify(env)).toEqual({
        HOME: '/h',
        ...env,
        LC_ALL: 'C.UTF-8',
      });
    }
    for (const env of [
      { LANG: 'es_ES.UTF-8' },
      { LANG: 'C', LC_CTYPE: 'en_US.utf8' },
      { LANG: 'C', LC_ALL: 'C.UTF-8' },
      { LANG: 'es_ES.UTF-8', LC_ALL: '' },
    ]) {
      expect(envOf(env), JSON.stringify(env)).toEqual(env);
    }
  });

  it('explains how to build the engine when it is missing', () => {
    const root = mkdtempSync(join(tmpdir(), 'forja-empty-'));
    expect(() => engineCommand(base(root))).toThrow(EngineUnavailableError);
    expect(() => engineCommand(base(root))).toThrow('./gradlew :server:installDist');
  });
});
