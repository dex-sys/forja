// The folder beside a project (ADR-0009): `p.forja/` for `p.forja.json`, with its scripts as normal
// files. The project may come from someone else, so nothing here follows a link nor leaves it.
import { constants } from 'node:fs';
import * as fs from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import {
  isScriptFile,
  MAX_SCRIPT_BYTES,
  MAX_SCRIPT_NAME,
  scriptKey,
  type Script,
} from '@shared/project-file';
import type { ScriptProblem, ScriptRead } from '@shared/scripts';
import { stampOf, temporaryName, writeAtomic, writeReason, type Stamp } from './atomic-write';

const IGNORE_ALL = '*\n';
export const GITIGNORE = `# What a session says may have passwords in it, and a patched APK can be made again.
sessions/
patched/
`;
/** Who may read what is made: in the profile, only the user. */
export interface Modes {
  readonly folder: number;
  readonly file: number;
}

export const folderOf = (projectPath: string): string => resolve(projectPath).replace(/\.json$/i, '');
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

async function makeFolder(folder: string, modes: Modes, inside = scriptsIn(folder)): Promise<void> {
  for (const path of [folder, inside]) {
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

/**
 * The one above may have come with the project, and leave them in: what an app says may have secrets.
 * So may this one: one that says anything else is put right.
 */
async function ignoreAll(sessions: string, modes: Modes): Promise<void> {
  const path = join(sessions, '.gitignore');
  const there = await fs.lstat(path).catch(() => null);
  if (there?.isFile() && there.size === IGNORE_ALL.length && (await fs.readFile(path, 'utf8')) === IGNORE_ALL) return;
  // The link, not what it leads to.
  if (there?.isDirectory()) await fs.rename(path, `${path}-${String(Date.now())}`);
  else if (there) await fs.rm(path);
  await fs.writeFile(path, IGNORE_ALL, { flag: 'wx', mode: modes.file });
}

/**
 * What a session said (S5-06), in a new file of `sessions/`, which git leaves out. Gives its path.
 * `parts` is written as it comes: it may be long.
 */
export async function writeSession(
  folder: string,
  name: string,
  parts: Iterable<string>,
  modes: Modes,
): Promise<string> {
  const sessions = join(folder, 'sessions');
  await makeFolder(folder, modes, sessions);
  await ignoreAll(sessions, modes);
  for (let n = 1; ; n++) {
    const path = join(sessions, n === 1 ? `${name}.jsonl` : `${name}-${String(n)}.jsonl`);
    if (!(await takeName(path, modes))) continue;
    try {
      await fs.writeFile(path, parts, { flush: true });
      return path;
    } catch (e) {
      await fs.rm(path, { force: true }).catch(() => undefined);
      throw e;
    }
  }
}

/**
 * What the sessions said goes with the project. One that cannot be taken stays where it was, and
 * nothing there is written over.
 */
export async function takeSessions(from: string, to: string, modes: Modes): Promise<void> {
  const old = join(from, 'sessions');
  const names = await fs.readdir(old).catch(() => []);
  const files = names.filter((name) => name.endsWith('.jsonl'));
  if (files.length === 0 || !(await fs.lstat(old)).isDirectory()) return;
  const sessions = join(to, 'sessions');
  await makeFolder(to, modes, sessions);
  await ignoreAll(sessions, modes);
  for (const name of files) {
    const path = join(old, name);
    if (!(await fs.lstat(path)).isFile()) continue;
    // Its name is taken first, with who may read it there.
    if (!(await takeName(join(sessions, name), modes))) continue;
    try {
      await fs.copyFile(path, join(sessions, name));
    } catch (e) {
      await fs.rm(join(sessions, name), { force: true }).catch(() => undefined);
      throw e;
    }
    await fs.rm(path);
  }
  const ours = join(old, '.gitignore');
  const left = await fs.readdir(old).catch(() => []);
  if (left.length === 1 && (await fs.readFile(ours, 'utf8').catch(() => '')) === IGNORE_ALL) await fs.rm(ours);
  await fs.rmdir(old).catch(() => undefined);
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
  // It may have had only what its sessions said.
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

const PROBLEMS: Record<Exclude<ScriptProblem, 'missing'>, string> = {
  link: 'it is a link',
  tooLarge: 'it is larger than 1 MB',
  notText: 'it is not UTF-8',
  unreadable: 'it cannot be read',
};
const NAMED = 5;

const named = (names: readonly string[]) =>
  names.length <= NAMED
    ? names.join(', ')
    : `${names.slice(0, NAMED).join(', ')} and ${String(names.length - NAMED)} more`;

/** What to tell of the scripts of a project as it opens; undefined if they are all there. */
export async function scriptsNotice(
  projectPath: string,
  { scripts, unread }: { readonly scripts: readonly Script[]; readonly unread: number },
): Promise<string | undefined> {
  const folder = folderOf(projectPath);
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
    said.push(`${what} not in the folder ${basename(folder)}, beside the project: ${named(missing)}.`);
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
