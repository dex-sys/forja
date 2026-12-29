import { closeSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import type { FridaTarget } from '@shared/frida';

/** The processor a Linux program is for, in its header (`e_machine`). */
export const MACHINES: Readonly<Record<string, number>> = {
  'arm64-v8a': 0xb7,
  x86_64: 0x3e,
  'armeabi-v7a': 0x28,
  x86: 0x03,
};

/**
 * Where Frida looks for the gadget it puts in debuggable apps. It has that name also in a device
 * of 64 bits that is not ARM (seen in S5-01), so whether it is for the device is read in it.
 */
export function gadgetFile(
  arch: string,
  env: NodeJS.ProcessEnv,
  home: string,
): Pick<FridaTarget, 'gadgetFile' | 'hasGadget'> {
  const name = `gadget-android-${arch.includes('64') ? 'arm64' : 'arm'}.so`;
  const { XDG_CACHE_HOME: told } = env;
  const cache = told === undefined || told === '' ? join(home, '.cache') : told;
  const file = join(cache, 'frida', name);
  return {
    gadgetFile: file.startsWith(`${home}/`) ? `~${file.slice(home.length)}` : file,
    hasGadget: machineOf(file) === MACHINES[arch],
  };
}

/** -1 if it is not a program, or cannot be read. */
export function machineOf(file: string): number {
  let fd: number | undefined;
  try {
    fd = openSync(file, 'r');
    const header = Buffer.alloc(20);
    const read = readSync(fd, header, 0, header.length, 0);
    return read === 20 && header.toString('latin1', 0, 4) === '\x7fELF' ? header.readUInt16LE(18) : -1;
  } catch {
    return -1;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
