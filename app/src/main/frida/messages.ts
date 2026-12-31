// Checks what comes from the Frida bridge before anybody uses it (RNF-18): what is inside was
// written by a script, by an app or by a device.
import {
  LOG_LEVELS,
  type FridaAnswer,
  type FridaApp,
  type FridaDevice,
  type FridaDeviceInfo,
  type FridaEvent,
  type FridaInfo,
  type FridaMessage,
  type FridaProcess,
} from '@shared/frida';

type Fields = Readonly<Record<string, unknown>>;

export class UnexpectedAnswerError extends Error {}

function fields(value: unknown): Fields {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new UnexpectedAnswerError('not an object');
  }
  return value as Fields;
}

function text(from: Fields, key: string): string {
  const value = from[key];
  if (typeof value !== 'string') throw new UnexpectedAnswerError(`'${key}' is not a text`);
  return value;
}

function integer(from: Fields, key: string): number {
  const value = from[key];
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    throw new UnexpectedAnswerError(`'${key}' is not a number`);
  }
  return value as number;
}

function flag(from: Fields, key: string): boolean {
  const value = from[key];
  if (typeof value !== 'boolean') throw new UnexpectedAnswerError(`'${key}' is not true or false`);
  return value;
}

const orNull = <T>(read: (from: Fields, key: string) => T, from: Fields, key: string): T | null =>
  from[key] === null ? null : read(from, key);

const listOf =
  <T>(read: (value: unknown) => T) =>
  (value: unknown): T[] => {
    if (!Array.isArray(value)) throw new UnexpectedAnswerError('not a list');
    return value.map(read);
  };

export function parseInfo(value: unknown): FridaInfo {
  const f = fields(value);
  return { frida: text(f, 'frida'), python: text(f, 'python'), java: flag(f, 'java') };
}

export const parseDevices = listOf((value): FridaDevice => {
  const f = fields(value);
  return { id: text(f, 'id'), name: text(f, 'name') };
});

export function parseDeviceInfo(value: unknown): FridaDeviceInfo {
  const f = fields(value);
  return {
    // Whatever is not said to be complete is not.
    access: text(f, 'access') === 'full' ? 'full' : 'jailed',
    arch: text(f, 'arch'),
    system: text(f, 'system'),
    version: text(f, 'version'),
    apiLevel: orNull(integer, f, 'apiLevel'),
  };
}

export const parseApps = listOf((value): FridaApp => {
  const f = fields(value);
  return { id: text(f, 'id'), name: text(f, 'name'), pid: integer(f, 'pid') };
});

export const parseProcesses = listOf((value): FridaProcess => {
  const f = fields(value);
  return { pid: integer(f, 'pid'), name: text(f, 'name') };
});

export const parseAgain = (value: unknown): number[] => {
  const { again } = fields(value);
  return Array.isArray(again) ? again.filter((n): n is number => typeof n === 'number') : [];
};

export function parseAnswer(value: unknown): FridaAnswer {
  const f = fields(value);
  return { kind: text(f, 'kind'), text: text(f, 'text'), cut: flag(f, 'cut') };
}

export const parseNames = listOf((value): string => {
  if (typeof value !== 'string') throw new UnexpectedAnswerError('not a name');
  return value;
});

export const parsePid = (value: unknown): number => integer(fields(value), 'pid');

export function parseEvent(name: unknown, params: unknown): FridaEvent {
  const f = fields(params);
  switch (name) {
    case 'message':
      return { kind: 'message', message: parseMessage(f) };
    case 'dropped':
      return { kind: 'dropped', count: integer(f, 'count') };
    case 'detached':
      return {
        kind: 'detached',
        session: integer(f, 'session'),
        reason: text(f, 'reason'),
        crash: orNull(text, f, 'crash'),
      };
    case 'began':
      return { kind: 'began', session: integer(f, 'session'), pid: integer(f, 'pid') };
    case 'interrupted':
      return { kind: 'interrupted', session: integer(f, 'session'), script: integer(f, 'script') };
    case 'lost':
      return {
        kind: 'lost',
        session: integer(f, 'session'),
        script: integer(f, 'script'),
        why: text(f, 'why'),
      };
    default:
      throw new UnexpectedAnswerError('an event nobody knows');
  }
}

function parseMessage(f: Fields): FridaMessage {
  const from = { session: integer(f, 'session'), script: integer(f, 'script'), cut: flag(f, 'cut') };
  switch (f.kind) {
    case 'log':
      return {
        ...from,
        kind: 'log',
        level: LOG_LEVELS.find((level) => level === f.level) ?? 'info',
        text: text(f, 'text'),
      };
    case 'send':
      return {
        ...from,
        kind: 'send',
        json: text(f, 'json'),
        data: orNull(text, f, 'data'),
        dataSize: integer(f, 'dataSize'),
      };
    case 'error':
      return {
        ...from,
        kind: 'error',
        text: text(f, 'text'),
        stack: text(f, 'stack'),
        line: orNull(integer, f, 'line'),
        column: orNull(integer, f, 'column'),
      };
    default:
      throw new UnexpectedAnswerError('a message of no kind');
  }
}
