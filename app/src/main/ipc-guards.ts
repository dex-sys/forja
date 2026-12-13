// Checks every IPC handler runs before acting. Pure, so it is tested without Electron.
import { isAppUrl } from './navigation';

/** The parts of a sender frame the checks look at (Electron's WebFrameMain). */
export interface SenderFrame {
  readonly url: string;
  readonly parent: unknown;
}

/** Only the app's own document, in the top frame, may call the main process. */
export function isTrustedSender(
  frame: SenderFrame | null | undefined,
  appUrl: string,
): frame is SenderFrame {
  return frame?.parent === null && isAppUrl(frame.url, appUrl);
}

/** Argument parser for a channel that takes none: anything sent is a sign of misuse. */
export function noArgs(args: readonly unknown[]): [] {
  if (args.length > 0) throw new Error(`Expected no arguments, got ${args.length}`);
  return [];
}
