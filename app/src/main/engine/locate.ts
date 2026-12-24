import { readdirSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { type EngineCommand, EngineUnavailableError } from './engine-process';

export interface LocateOptions {
  readonly isPackaged: boolean;
  /** `app.getAppPath()`: the app/ folder in development. */
  readonly appPath: string;
  readonly resourcesPath: string;
  readonly env: NodeJS.ProcessEnv;
  readonly totalMemoryBytes: number;
}

const MAIN_CLASS = 'forja.server.Main';
const MAX_HEAP_MB = 4096;

export function heapMb(totalMemoryBytes: number): number {
  return Math.min(Math.floor(totalMemoryBytes / 2 / 2 ** 20), MAX_HEAP_MB);
}

/**
 * The engine's environment. The JVM writes file names in the charset of the locale it starts with
 * (`sun.jnu.encoding`, which `-Dfile.encoding` does not change): without a UTF-8 one it cannot
 * open a path with an accent. The first of these variables that has a value sets the charset.
 */
function engineEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const locale = [env.LC_ALL, env.LC_CTYPE, env.LANG].find((v) => v !== undefined && v !== '') ?? '';
  return /utf-?8/i.test(locale) ? env : { ...env, LC_ALL: 'C.UTF-8' };
}

/**
 * Builds the command that launches the engine.
 *
 * - Jars: `FORJA_ENGINE_LIB`, else the Gradle `installDist` output in development, else
 *   `resources/engine/lib` in a packaged build.
 * - Java: `FORJA_JAVA`; else, packaged, the bundled JRE (`resources/engine/jre`, ADR-0003), never
 *   the system's: the person's Java (or its absence) must not matter; in development,
 *   `$JAVA_HOME/bin/java`, else `java` from the PATH.
 * - Heap: min(50 % of RAM, 4 GB) (RNF-07). Out of it, the engine ends and says so (ADR-0003).
 */
export function engineCommand(o: LocateOptions): EngineCommand {
  const libDir =
    o.env.FORJA_ENGINE_LIB ??
    (o.isPackaged
      ? join(o.resourcesPath, 'engine', 'lib')
      : join(o.appPath, '..', 'engine', 'server', 'build', 'install', 'forja-engine', 'lib'));

  let jars: string[];
  try {
    jars = readdirSync(libDir).filter((f) => f.endsWith('.jar'));
  } catch {
    jars = [];
  }
  if (jars.length === 0) {
    throw new EngineUnavailableError(
      o.isPackaged
        ? `The engine files are missing from ${libDir}. Reinstall Forja.`
        : `The engine is not built: no jars in ${libDir}. Run ./gradlew :server:installDist in engine/.`,
    );
  }

  const java =
    o.env.FORJA_JAVA ??
    (o.isPackaged
      ? join(o.resourcesPath, 'engine', 'jre', 'bin', 'java')
      : o.env.JAVA_HOME
        ? join(o.env.JAVA_HOME, 'bin', 'java')
        : 'java');
  const heap = heapMb(o.totalMemoryBytes);

  return {
    command: java,
    env: engineEnv(o.env),
    args: [
      // The JVM's own logging writes warnings to stdout by default, which would corrupt the
      // JSON-RPC channel: send it to stderr (same flags as engine/server's start script).
      '-Xlog:disable',
      '-Xlog:all=warning:stderr',
      `-Xmx${heap}m`,
      // Without the heap nothing is to be trusted: it ends, and Forja offers to restart it. The
      // second flag keeps the JVM's last line off stdout, which is the JSON-RPC channel.
      '-XX:+ExitOnOutOfMemoryError',
      '-XX:+DisplayVMOutputToStderr',
      '-Djava.awt.headless=true',
      '-Dfile.encoding=UTF-8',
      '-cp',
      jars
        .sort()
        .map((j) => join(libDir, j))
        .join(delimiter),
      MAIN_CLASS,
    ],
  };
}
