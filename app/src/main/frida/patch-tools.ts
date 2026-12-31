// The programs `objection` needs, and the folder where it finds them its own way (S5-08): it thinks
// that it is in a home of its own, and they are in the user's (ADR-0010).
import { execFile } from 'node:child_process';
import { chmodSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { find } from './locate';
import { APKTOOL_SAYS } from './patch-progress';

export const TOOLS = ['aapt', 'apktool', 'zipalign', 'apksigner'] as const;
type Tool = (typeof TOOLS)[number];

/**
 * Whether that `apktool` keeps what it unpacks in its folder: before 2.9.2 (CVE-2024-21633), and in 3.0.0
 * and 3.0.1 (CVE-2026-39973), an APK writes wherever it wants. Debian fixed the first one in its 2.7.0.
 */
export function isSafeApktool(version: string): boolean {
  const debian = /^2\.7\.0\+dfsg-(\d+)(\+deb12u[1-9])?/.exec(version);
  if (debian) return Number(debian[1]) >= 7 || (debian[1] === '6' && debian[2] !== undefined);
  const [major = 0, minor = 0, patch = 0] = /^\d+\.\d+(?:\.\d+)?/.exec(version)?.[0].split('.').map(Number) ?? [];
  if (major === 3 && minor === 0) return patch >= 2;
  return major > 2 || (major === 2 && (minor > 9 || (minor === 9 && patch >= 2)));
}

/** What it says that it is; empty if it does not. Of Debian's, the package's: all of its 2.7.0 say the same. */
export async function apktoolVersion(path: string, env: NodeJS.ProcessEnv, signal: AbortSignal): Promise<string> {
  const ask = (program: string, args: readonly string[]) =>
    new Promise<string>((resolve) => {
      execFile(program, args, { env, signal, timeout: 30_000, encoding: 'utf8' }, (_error, out) => {
        resolve(/^(\d+\.\d+(?:\.\d+)?[\w.+~-]{0,40})[ \t\r]*$/m.exec(out)?.[1] ?? '');
      });
    });
  const said = await ask(path, ['--version']);
  if (said !== '2.7.0-dirty' || !['/usr/bin/apktool', '/bin/apktool'].includes(path)) return said;
  return (await ask('/usr/bin/dpkg-query', ['-W', '-f=${Version}\\n', 'apktool'])) || said;
}

export interface PatchTools {
  readonly objection: string | undefined;
  readonly tools: Readonly<Record<Tool, string | undefined>>;
  /** In the order in which they are said. */
  readonly missing: readonly string[];
}

/** Beside the PATH: where pipx, and Android's own tools, leave them. */
export function findPatchTools(env: NodeJS.ProcessEnv, home: string): PatchTools {
  const folders = [...(env.PATH ?? '').split(delimiter), join(home, '.local', 'bin')];
  for (const sdk of [env.ANDROID_HOME, env.ANDROID_SDK_ROOT, join(home, 'Android', 'Sdk')]) {
    if (sdk) folders.push(...newest(join(sdk, 'build-tools')));
  }
  const objection = find('objection', folders);
  const tools = Object.fromEntries(TOOLS.map((name) => [name, find(name, folders)])) as PatchTools['tools'];
  return {
    objection,
    tools,
    missing: [...(objection ? [] : ['objection']), ...TOOLS.filter((name) => !tools[name])],
  };
}

function newest(folder: string): string[] {
  try {
    const numeric = new Intl.Collator('en', { numeric: true });
    return readdirSync(folder)
      .sort((a, b) => numeric.compare(b, a))
      .map((name) => join(folder, name));
  } catch {
    return [];
  }
}

/**
 * Takes out where each component runs, and the list of processes of Android 11, whose entries are nothing
 * without their names. In what `apktool` writes, a `<` or a quote is only of the XML itself.
 */
const ONE_PROCESS =
  's#<processes[[:space:]]*/>##g; s#<processes[[:space:]]*>.*</processes>##; ' +
  ':a; s#(<(application|activity|activity-alias|service|receiver|provider)[[:space:]][^<]*)' +
  '[[:space:]]([[:alnum:]_.-]+:)?process="[^"]*"#\\1#g; ta';

const quoted = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`;

/** Puts in `folder` how to call each one, and gives the environment to run `objection` with. */
export function shims(
  folder: string,
  { tools }: PatchTools,
  env: NodeJS.ProcessEnv,
  home: string,
  /** Everything of the app goes in its main process (#260). */
  together = false,
): NodeJS.ProcessEnv {
  const [bin, own, temporary, frames] = ['bin', 'home', 'tmp', 'frames'].map((n) => join(folder, n)) as [
    string,
    string,
    string,
    string,
  ];
  for (const path of [bin, own, temporary, frames]) mkdirSync(path, { recursive: true });
  const put = (name: string, script: string) => {
    writeFileSync(join(bin, name), `#!/bin/sh\n${script}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  // Java does not follow TMPDIR: without this, what is cancelled would stay in /tmp.
  const java = [env.JAVA_TOOL_OPTIONS, `"-Djava.io.tmpdir=${temporary}"`].filter(Boolean).join(' ');
  const as = `export HOME=${quoted(home)}`;
  // Java says on the way of the errors that it has been told so, and `objection` takes all that comes
  // by there for a failure.
  const quiet = (run: string, out = '&1') =>
    `export JAVA_TOOL_OPTIONS=${quoted(java)}\n` +
    `{ said=$( { ${run} 1>&3; } 2>&1 ); code=$?; } 3>${out}\n` +
    `[ -z "$said" ] || printf '%s\\n' "$said" | while IFS= read -r line; do\n` +
    `  case "$line" in 'Picked up JAVA_TOOL_OPTIONS'*) ;; *) printf '%s\\n' "$line" >&2 ;; esac\ndone\nexit $code`;
  // What `apktool` says as it works goes where it can be read at once: `objection` keeps it for itself.
  const says = quoted(join(folder, APKTOOL_SAYS));
  for (const name of TOOLS) {
    const path = quoted(tools[name] ?? name);
    if (name === 'apksigner') put(name, `${as}\n${quiet(`${path} "$@"`)}`);
    else if (name !== 'apktool') put(name, `${as}\nexec ${path} "$@"`);
    // `objection` empties the folder of frameworks: the user's stays as it is, and it has its own.
    else {
      // What `decode` wrote: a value has no quotes nor new lines in it.
      const merged = together
        ? `[ "$1" != build ] || for folder in "$@"; do\n  [ ! -f "$folder/AndroidManifest.xml" ] || ` +
          `sed -i -z -E ${quoted(ONE_PROCESS)} "$folder/AndroidManifest.xml"\ndone\n`
        : '';
      put(
        name,
        `${as}\n${merged}case "$1" in\n  empty-framework-dir) exit 0 ;;\n  decode|build) command=$1; shift; ` +
          `set -- "$command" --frame-path ${quoted(frames)} "$@"\n    ${quiet(`${path} "$@"`, `>${says}`)} ;;\nesac\n${quiet(`${path} "$@"`)}`,
      );
    }
  }
  // It asks for it to be there, and does not use it: the processor is always said.
  put('adb', 'exit 1');
  const nowhere = 'http://127.0.0.1:9';
  return {
    ...env,
    PATH: [bin, env.PATH ?? ''].join(delimiter),
    HOME: own,
    TMPDIR: temporary,
    // Where `pip install --user` leaves what is run.
    PYTHONUSERBASE: env.PYTHONUSERBASE ?? join(home, '.local'),
    PYTHONUNBUFFERED: '1',
    // It has nothing to ask the network for. If it tried, it would not get out of here (RNF-16).
    http_proxy: nowhere,
    https_proxy: nowhere,
    HTTP_PROXY: nowhere,
    HTTPS_PROXY: nowhere,
    no_proxy: '',
    NO_PROXY: '',
  };
}
