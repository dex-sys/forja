// What the window may ask of a live session (S5-06), checked before anybody uses it.
import { ATTACH_HOWS, type AttachHow } from '@shared/frida';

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
