/** What `frida-server --version` says, among what the phone may add, such as a warning of its linker. */
export const versionIn = (said: string): string | null => /^\s*(\d+\.\d+\.\d+)\s*$/m.exec(said)?.[1] ?? null;
