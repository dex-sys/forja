// The folder of the scripts of the open project, as normal files (ADR-0009, ADR-0011): beside its
// JSON, or in the profile for a project in one file. It may come from someone else, so nothing here
// follows a link nor leaves it.
import { constants } from 'node:fs';
import * as fs from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import {
  isScriptFile,
  MAX_SCRIPT_BYTES,
  MAX_SCRIPT_NAME,
  scriptKey,
  type Script,
} from '@shared/project-file';
import type { ScriptProblem, ScriptRead } from '@shared/scripts';
import { stampOf, temporaryName, writeAtomic, writeReason, type Stamp } from './atomic-write';

export const GITIGNORE = `# What a session says may have passwords in it, and a patched APK can be made again.
sessions/
patched/
`;
/** Who may read what is made: in the profile, only the user. */
export interface Modes {
  readonly folder: number;
  readonly file: number;
}

/** `p.forja/` for `p.forja.json`. */
export const folderBeside = (jsonPath: string): string => resolve(jsonPath).replace(/\.json$/i, '');
export const scriptsIn = (folder: string) => join(folder, 'scripts');

const codeOf = (e: unknown) => (e instanceof Error && 'code' in e ? String(e.code) : '');
export const exists = (path: string): Promise<boolean> =>
  fs.lstat(path).then(
    () => true,
    () => false,
  );

/** What is wrong with the folder, or with that of its scripts; null if they can be used. */
export async function folderProblem(folder: string): Promise<ScriptProblem | null> {
  for (const path of [folder, scriptsIn(folder)]) {
    try {
      const info = await fs.lstat(path);
      if (info.isSymbolicLink()) return 'link';
      if (!info.isDirectory()) return 'missing';
    } catch (e) {
      return codeOf(e) === 'ENOENT' ? 'missing' : 'unreadable';
    }
  }
  return null;
}

export async function readScript(folder: string, file: string): Promise<ScriptRead> {
  const wrong = isScriptFile(file) ? await folderProblem(folder) : 'unreadable';
  if (wrong) return { problem: wrong };
  let handle;
  try {
    // A link is not followed, and a pipe does not wait for anybody.
    const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = constants;
    handle = await fs.open(join(scriptsIn(folder), file), O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    const info = await handle.stat();
    if (!info.isFile()) return { problem: 'unreadable' };
    if (info.size > MAX_SCRIPT_BYTES) return { problem: 'tooLarge' };
    const bytes = await handle.readFile();
    if (bytes.length > MAX_SCRIPT_BYTES) return { problem: 'tooLarge' };
    // Fatal, and with its mark if it has one: what is written back is what there was.
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    return { text, stamp: stampOf(info) };
  } catch (e) {
    if (e instanceof TypeError) return { problem: 'notText' };
    const code = codeOf(e);
    if (code === 'ELOOP') return { problem: 'link' };
    return { problem: code === 'ENOENT' ? 'missing' : 'unreadable' };
  } finally {
    await handle?.close();
  }
}

class NotAFolder extends Error {}

/** Why a script was not written, to show. */
export const scriptReason = (e: unknown): string =>
  e instanceof NotAFolder ? e.message : writeReason(e);

/** Makes the folder of the scripts, if it is not there. */
export async function makeFolder(folder: string, modes: Modes): Promise<void> {
  for (const path of [folder, scriptsIn(folder)]) {
    await fs.mkdir(path, { mode: modes.folder }).catch((e: unknown) => {
      if (codeOf(e) !== 'EEXIST') throw e;
    });
    // Before going into it: a link would lead out of the project.
    if (!(await fs.lstat(path)).isDirectory()) {
      throw new NotAFolder(`${basename(path)} is a link, or is not a folder.`);
    }
  }
  await fs
    .writeFile(join(folder, '.gitignore'), GITIGNORE, { flag: 'wx', mode: modes.file })
    .catch((e: unknown) => {
      if (codeOf(e) !== 'EEXIST') throw e; // the user's own stays
    });
}

/** Cut if it has to be: a name too long would not be one of a script. */
function numbered(stem: string, n: number): string {
  const end = `-${String(n)}.js`;
  let start = stem.slice(0, MAX_SCRIPT_NAME - end.length);
  // Not by the middle of a character.
  while (!isScriptFile(start + end)) start = start.slice(0, -1);
  return start + end;
}

/**
 * A new script, called `file` or, if there is one or `taken` has it, `file-2`…: nothing that is
 * there is written over, whether the project knows it or not.
 */
export async function createScript(
  folder: string,
  file: string,
  text: string,
  taken: readonly Script[],
  modes: Modes,
): Promise<{ readonly file: string; readonly stamp: Stamp }> {
  await makeFolder(folder, modes);
  const names = new Set(taken.map((s) => scriptKey(s.file)));
  const stem = file.slice(0, -'.js'.length);
  for (let n = 1; ; n++) {
    const name = n === 1 ? file : numbered(stem, n);
    if (names.has(scriptKey(name))) continue;
    const stamp = await writeNew(join(scriptsIn(folder), name), text, modes);
    if (stamp) return { file: name, stamp };
  }
}

/** Null if there is something called so already. */
async function writeNew(path: string, text: string, modes: Modes): Promise<Stamp | null> {
  if (!(await takeName(path, modes))) return null;
  try {
    // The text goes in whole or not at all.
    return await writeAtomic(path, text);
  } catch (e) {
    await fs.rm(path, { force: true }).catch(() => undefined);
    throw e;
  }
}

async function takeName(path: string, modes: Modes): Promise<boolean> {
  try {
    await fs.writeFile(path, '', { flag: 'wx', mode: modes.file });
    return true;
  } catch (e) {
    if (codeOf(e) === 'EEXIST') return false;
    throw e;
  }
}

/** Writes a script of the project that is not there any more, with the name it had. */
export async function writeAgain(
  folder: string,
  file: string,
  text: string,
  modes: Modes,
): Promise<Stamp | 'changed'> {
  if (!isScriptFile(file)) return 'changed';
  await makeFolder(folder, modes);
  return (await writeNew(join(scriptsIn(folder), file), text, modes)) ?? 'changed';
}

/** Nothing that is there is written over: `taken` then. */
export async function renameScript(
  folder: string,
  from: string,
  to: string,
  modes: Modes,
): Promise<'done' | 'taken' | 'changed'> {
  if (!isScriptFile(from) || !isScriptFile(to) || (await folderProblem(folder))) return 'changed';
  const old = join(scriptsIn(folder), from);
  const path = join(scriptsIn(folder), to);
  const info = await fs.lstat(old).catch(() => null);
  if (!info?.isFile()) return 'changed';
  if (!(await takeName(path, modes))) {
    // Only its capitals change, where they make no difference: it is the same file.
    const there = await fs.lstat(path).catch(() => null);
    const same = scriptKey(from) === scriptKey(to) && there?.ino === info.ino && there.dev === info.dev;
    if (!same) return 'taken';
    await fs.rename(old, path);
    return 'done';
  }
  try {
    await fs.rename(old, path);
    return 'done';
  } catch (e) {
    await fs.rm(path, { force: true }).catch(() => undefined);
    throw e;
  }
}

/** Writes a script that is there, if it is as it was when `stamp` was taken. */
export async function writeScript(
  folder: string,
  file: string,
  text: string,
  stamp: Stamp,
): Promise<Stamp | 'changed'> {
  if (!isScriptFile(file) || (await folderProblem(folder))) return 'changed';
  const path = join(scriptsIn(folder), file);
  const info = await fs.lstat(path).catch(() => null);
  if (!info?.isFile() || info.mtimeMs !== stamp.mtimeMs || info.size !== stamp.size) return 'changed';
  return writeAtomic(path, text);
}

/** The scripts in `folder` that can be read and are none of `known`. */
export async function otherScripts(folder: string, known: Iterable<string>): Promise<string[]> {
  const names = new Set([...known].map(scriptKey));
  const found: string[] = [];
  for (const file of (await fs.readdir(scriptsIn(folder))).sort()) {
    if (!isScriptFile(file) || names.has(scriptKey(file)) || 'problem' in (await readScript(folder, file))) continue;
    found.push(file);
  }
  return found;
}

export async function removeScript(folder: string, file: string): Promise<void> {
  if (isScriptFile(file) && !(await folderProblem(folder))) {
    await fs.rm(join(scriptsIn(folder), file), { force: true });
  }
}

/**
 * The scripts that can be read, in a new folder beside where they are to go: whoever asks gives it
 * its name once everything is in it. Null if there were none.
 */
export async function copyScripts(
  from: string,
  beside: string,
  scripts: readonly Script[],
  modes: Modes,
): Promise<string | null> {
  const folder = join(beside, temporaryName());
  let copied = 0;
  try {
    for (const { file } of scripts) {
      const read = await readScript(from, file);
      if ('problem' in read) continue;
      if (copied++ === 0) await makeFolder(folder, modes);
      await fs.writeFile(join(scriptsIn(folder), file), read.text, {
        flag: 'wx',
        mode: modes.file,
        flush: true,
      });
    }
    return copied > 0 ? folder : null;
  } catch (e) {
    await fs.rm(folder, { recursive: true, force: true }).catch(() => undefined);
    throw e;
  }
}

/** Removes from `folder` the scripts that `copy` has the same; what else there is stays. */
export async function removeCopied(
  folder: string,
  copy: string,
  scripts: readonly Script[],
): Promise<void> {
  // It may have only what its sessions said, from before 1.0.0.
  const problem = await folderProblem(folder);
  if (problem && problem !== 'missing') return;
  for (const { file } of problem ? [] : scripts) {
    const [there, here] = await Promise.all([readScript(copy, file), readScript(folder, file)]);
    if ('text' in there && 'text' in here && there.text === here.text) await removeScript(folder, file);
  }
  const ignore = join(folder, '.gitignore');
  if ((await fs.readFile(ignore, 'utf8').catch(() => '')) === GITIGNORE) await fs.rm(ignore);
  // Only if they are empty.
  await fs.rmdir(scriptsIn(folder)).catch(() => undefined);
  await fs.rmdir(folder).catch(() => undefined);
}

/** Whether `folder` has only scripts that `copy` has the same, and what Forja puts there. */
export async function isAllCopied(folder: string, copy: string): Promise<boolean> {
  if (await folderProblem(folder)) return false;
  for (const name of await fs.readdir(folder)) {
    if (name === 'scripts') continue;
    if (name !== '.gitignore' || (await fs.readFile(join(folder, name), 'utf8').catch(() => '')) !== GITIGNORE) return false;
  }
  for (const file of await fs.readdir(scriptsIn(folder))) {
    const [there, here] = await Promise.all([readScript(copy, file), readScript(folder, file)]);
    if (!('text' in there && 'text' in here && there.text === here.text)) return false;
  }
  return true;
}

/** Writes `scripts` in a new folder at `folder`, in place of what there was: whole or not at all. */
export async function unpackScripts(
  folder: string,
  scripts: ReadonlyMap<string, Uint8Array>,
  modes: Modes,
): Promise<void> {
  const made = join(dirname(folder), temporaryName());
  try {
    await makeFolder(made, modes);
    for (const [file, bytes] of scripts) {
      if (isScriptFile(file)) await fs.writeFile(join(scriptsIn(made), file), bytes, { flag: 'wx', mode: modes.file });
    }
    await fs.rm(folder, { recursive: true, force: true });
    await fs.rename(made, folder);
  } catch (e) {
    await fs.rm(made, { recursive: true, force: true }).catch(() => undefined);
    throw e;
  }
}

const PROBLEMS: Record<Exclude<ScriptProblem, 'missing'>, string> = {
  link: 'it is a link',
  tooLarge: 'it is larger than 1 MB',
  notText: 'it is not UTF-8',
  unreadable: 'it cannot be read',
};
const NAMED = 5;

export const named = (names: readonly string[]) =>
  names.length <= NAMED
    ? names.join(', ')
    : `${names.slice(0, NAMED).join(', ')} and ${String(names.length - NAMED)} more`;

/** The folder of the scripts of a project, and where the user knows them to be. */
export interface ScriptsPlace {
  readonly folder: string;
  readonly where: string;
}

/** What to tell of the scripts of a project as it opens; undefined if they are all there. */
export async function scriptsNotice(
  { folder, where }: ScriptsPlace,
  { scripts, unread }: { readonly scripts: readonly Script[]; readonly unread: number },
): Promise<string | undefined> {
  const missing: string[] = [];
  const wrong: string[] = [];
  for (const { file } of scripts) {
    const read = await readScript(folder, file);
    if (!('problem' in read)) continue;
    if (read.problem === 'missing') missing.push(file);
    else wrong.push(`${file} (${PROBLEMS[read.problem]})`);
  }
  const said: string[] = [];
  if (missing.length) {
    const what = missing.length === 1 ? '1 script is' : `${String(missing.length)} scripts are`;
    said.push(`${what} not in ${where}: ${named(missing)}.`);
  }
  if (wrong.length) {
    const what = wrong.length === 1 ? '1 script' : `${String(wrong.length)} scripts`;
    said.push(`${what} cannot be used: ${named(wrong)}.`);
  }
  if (unread) {
    const what = unread === 1 ? '1 entry' : `${String(unread)} entries`;
    said.push(`${what} of its list of scripts cannot be used.`);
  }
  return said.length ? said.join(' ') : undefined;
}
