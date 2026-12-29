import { readdirSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { MEMORY_GB } from '@shared/settings';
import { type EngineCommand, EngineUnavailableError } from './engine-process';

export interface LocateOptions {
  readonly isPackaged: boolean;
  /** `app.getAppPath()`: the app/ folder in development. */
  readonly appPath: string;
  readonly resourcesPath: string;
  readonly env: NodeJS.ProcessEnv;
  /** The engine's memory. */
  readonly heapMb: number;
  /** Makes it a folder of its own for temporary files; without one, the system's. */
  readonly newTempDir?: () => string | undefined;
}

const MAIN_CLASS = 'forja.server.Main';
const MAX_HEAP_MB = 4096;

/** What Forja gives the engine by itself: min(50 % of RAM, 4 GB) (RNF-07). */
export function automaticMb(totalMemoryBytes: number): number {
  return Math.min(Math.floor(totalMemoryBytes / 2 / 2 ** 20), MAX_HEAP_MB);
}

/** What the user may choose here: up to 75 % of RAM, so that the rest still works. */
export function memoryChoices(totalMemoryBytes: number): number[] {
  return MEMORY_GB.filter((gb) => gb * 2 ** 30 <= totalMemoryBytes * 0.75);
}

/** The engine's memory for a setting; one with no room in this computer is as if not chosen. */
export function heapMb(chosenGb: number | null, totalMemoryBytes: number): number {
  return chosenGb !== null && memoryChoices(totalMemoryBytes).includes(chosenGb)
    ? chosenGb * 1024
    : automaticMb(totalMemoryBytes);
}

/**
 * The engine's environment. The JVM writes file names in the charset of the locale it starts with
 * (`sun.jnu.encoding`, which `-Dfile.encoding` does not change): without a UTF-8 one it cannot
 * open a path with an accent. Always this one, which needs nothing installed: a locale named
 * UTF-8 may not be there, and the JVM then starts in ASCII.
 *
 * The bundled JRE does not get the options meant for the Java programs of the person: an agent or a
 * flag it does not have would keep it from starting, and `_JAVA_OPTIONS` wins over the heap below.
 */
function engineEnv(env: NodeJS.ProcessEnv, bundled: boolean): NodeJS.ProcessEnv {
  const own: NodeJS.ProcessEnv = { ...env, LC_ALL: 'C.UTF-8' };
  if (bundled) for (const name of JAVA_OPTIONS) Reflect.deleteProperty(own, name);
  return own;
}

/** What a JVM, or its launcher, takes options from. */
const JAVA_OPTIONS = ['JAVA_TOOL_OPTIONS', '_JAVA_OPTIONS', 'JDK_JAVA_OPTIONS'];

/**
 * Builds the command that launches the engine.
 *
 * - Jars: `FORJA_ENGINE_LIB`, else the Gradle `installDist` output in development, else
 *   `resources/engine/lib` in a packaged build.
 * - Java: `FORJA_JAVA`; else, packaged, the bundled JRE (`resources/engine/jre`, ADR-0003), never
 *   the system's: the person's Java (or its absence) must not matter; in development,
 *   `$JAVA_HOME/bin/java`, else `java` from the PATH.
 * - Heap: the one given (RNF-07). Out of it, the engine ends and says so (ADR-0003).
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

  // Last: nobody deletes the folder of an engine that is not there to start.
  const tempDir = o.newTempDir?.();
  return {
    command: java,
    env: engineEnv(o.env, o.isPackaged && o.env.FORJA_JAVA === undefined),
    ...(tempDir !== undefined && { tempDir }),
    args: [
      // The JVM's own logging writes warnings to stdout by default, which would corrupt the
      // JSON-RPC channel: send it to stderr (same flags as engine/server's start script).
      '-Xlog:disable',
      '-Xlog:all=warning:stderr',
      `-Xmx${o.heapMb}m`,
      // Without the heap nothing is to be trusted: it ends, and Forja offers to restart it. The
      // second flag keeps the JVM's last line off stdout, which is the JSON-RPC channel.
      '-XX:+ExitOnOutOfMemoryError',
      '-XX:+DisplayVMOutputToStderr',
      '-Djava.awt.headless=true',
      '-Dfile.encoding=UTF-8',
      ...(tempDir === undefined ? [] : [`-Djava.io.tmpdir=${tempDir}`]),
      '-cp',
      jars
        .sort()
        .map((j) => join(libDir, j))
        .join(delimiter),
      MAIN_CLASS,
    ],
  };
}
