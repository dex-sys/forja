// What the two processes Forja launches, the engine and the Frida bridge, have in common.

/** With its control characters written out: names of the APK are in it, and it goes to a terminal. */
export const printable = (line: string): string =>
  line.replace(/[^\P{Cc}\t]|[\p{Cf}\p{Zl}\p{Zp}]/gu, (c) => `\\u{${(c.codePointAt(0) ?? 0).toString(16)}}`);

export function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function timeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`no answer to '${what}' after ${ms} ms`));
    }, ms);
  });
  return Promise.race([promise, expired]).finally(() => {
    clearTimeout(timer);
  });
}

export async function settlesWithin(promise: Promise<unknown>, ms: number): Promise<boolean> {
  try {
    await timeout(promise, ms, 'wait');
    return true;
  } catch {
    return false;
  }
}
