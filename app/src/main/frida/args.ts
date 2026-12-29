// What the window may ask of a live session (S5-06), checked before anybody uses it.
import { ATTACH_HOWS, MAX_TALK, SERVER_ACTIONS, type AttachHow, type ServerAction, type Talk } from '@shared/frida';

const isName = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 300;

function refuse(): never {
  throw new Error('Not something to ask of Frida');
}

/** One identifier: a device, or a script. */
export function parseDeviceArgs(args: readonly unknown[]): [string] {
  const [id] = args;
  return args.length === 1 && isName(id) ? [id] : refuse();
}

export function parseAttachArgs(args: readonly unknown[]): [number, string, string, AttachHow] {
  const [session, device, app, how] = args;
  const known = ATTACH_HOWS.find((h) => h === how);
  if (args.length !== 4 || !Number.isSafeInteger(session) || !isName(device) || !isName(app) || !known) {
    return refuse();
  }
  return [session as number, device, app, known];
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX_TALK;
const isScript = (v: unknown): v is string | null => v === null || isName(v);

export function parseTalkArgs(args: readonly unknown[]): [Talk] {
  const [asked] = args;
  if (args.length !== 1 || typeof asked !== 'object' || asked === null) return refuse();
  const { kind, script, source, name, args: given, message } = asked as Readonly<Record<string, unknown>>;
  if (!isScript(script)) return refuse();
  if (kind === 'run' && isText(source)) return [{ kind, script, source }];
  if (kind === 'call' && script !== null && isName(name) && isText(given)) {
    return [{ kind, script, name, args: given }];
  }
  if (kind === 'post' && isText(message)) return [{ kind, script, message }];
  return refuse();
}

/** The place, and what is written up to the caret. */
export function parseNamesArgs(args: readonly unknown[]): [string | null, string] {
  const [script, before] = args;
  return args.length === 2 && isScript(script) && isText(before) ? [script, before] : refuse();
}

export function parseServerArgs(args: readonly unknown[]): [string, ServerAction] {
  const [device, action] = args;
  const known = SERVER_ACTIONS.find((a) => a === action);
  return args.length === 2 && isName(device) && known ? [device, known] : refuse();
}
