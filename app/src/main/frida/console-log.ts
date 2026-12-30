// What a live session says (S5-06). It is kept here, whole, and the window takes it at its own pace:
// a script that floods never fills the window's queue. Nothing of it goes to disk unless asked.
import {
  MAX_CONSOLE_LINES,
  type ConsoleBatch,
  type ConsoleLine,
  type FridaMessage,
} from '@shared/frida';

/** Characters kept in all: a script may send 1 MB in each message. */
const MAX_KEPT = 64 * 1024 * 1024;
/** What the window takes at once, so that drawing it never holds it up. */
const BATCH_LINES = 1000;
const BATCH_CHARS = 300_000;
/** Of one line, for the window. */
export const SHOWN_CHARS = 10_000;
/** Bytes of the binary part of a message that are shown. */
const SHOWN_BYTES = 32;

export type Said = Omit<ConsoleLine, 'at' | 'more'>;

export interface ConsoleLimits {
  readonly lines: number;
  readonly chars: number;
}

export class ConsoleLog {
  readonly #limits: ConsoleLimits;
  readonly #now: () => number;
  readonly #onReady: () => void;
  /** Those let go of are taken out at once: each may be of megabytes. */
  #lines: (ConsoleLine | undefined)[] = [];
  /** Where the oldest kept is in `#lines`: they are not moved one by one. */
  #first = 0;
  /** The next one for the window. */
  #next = 0;
  #chars = 0;
  #lost = 0;
  /** The window knows that there is something, and will come for it. */
  #told = false;

  constructor(
    onReady: () => void,
    now: () => number = Date.now,
    limits: ConsoleLimits = { lines: MAX_CONSOLE_LINES, chars: MAX_KEPT },
  ) {
    this.#onReady = onReady;
    this.#now = now;
    this.#limits = limits;
  }

  add(said: Said): void {
    this.#lines.push({ ...said, at: this.#now(), more: 0 });
    this.#chars += said.text.length;
    while (
      this.#lines.length - this.#first > this.#limits.lines ||
      (this.#chars > this.#limits.chars && this.#lines.length - this.#first > 1)
    ) {
      this.#chars -= this.#lines[this.#first]?.text.length ?? 0;
      this.#lines[this.#first] = undefined;
      if (this.#next === this.#first) {
        this.#next++;
        this.#lost++;
      }
      this.#first++;
    }
    // Half of it is gone: worth moving the rest.
    if (this.#first > 1024 && this.#first * 2 > this.#lines.length) {
      this.#lines = this.#lines.slice(this.#first);
      this.#next -= this.#first;
      this.#first = 0;
    }
    if (this.#told) return;
    this.#told = true;
    this.#onReady();
  }

  /** What the window does not have yet. Once it has it all, it is told of the next. */
  take(): ConsoleBatch {
    const lines: ConsoleLine[] = [];
    let chars = 0;
    while (this.#next < this.#lines.length && lines.length < BATCH_LINES && chars < BATCH_CHARS) {
      const line = this.#lines[this.#next++];
      if (!line) break;
      const text = line.text.slice(0, SHOWN_CHARS);
      chars += text.length;
      lines.push({ ...line, text, more: line.text.length - text.length });
    }
    const lost = this.#lost;
    this.#lost = 0;
    const more = this.#next < this.#lines.length;
    this.#told = more;
    return { lines, lost, more };
  }

  clear(): void {
    this.#lines = [];
    this.#first = 0;
    this.#next = 0;
    this.#chars = 0;
    this.#lost = 0;
    this.#told = false;
  }

  get empty(): boolean {
    return this.#lines.length === this.#first;
  }

  /** All that is kept now, a line of JSON for each. */
  *saved(): Generator<string> {
    const lines = this.#lines.slice(this.#first).filter((line) => line !== undefined);
    for (const { at, level, script, text, line, column } of lines) {
      yield `${JSON.stringify({
        time: new Date(at).toISOString(),
        level,
        ...(script ? { script: script.file } : {}),
        text,
        ...(line === null ? {} : { line }),
        ...(column === null ? {} : { column }),
      })}\n`;
    }
  }
}

/** What a script said, as it reads in the console. */
export function saidBy(message: FridaMessage, script: ConsoleLine['script']): Said {
  const cut = message.cut ? '…' : '';
  switch (message.kind) {
    case 'log':
      return { script, level: message.level, text: message.text + cut, line: null, column: null };
    case 'send':
      return { script, level: 'info', text: sent(message, cut), line: null, column: null };
    case 'error': {
      const { text, stack, line, column } = message;
      // The stack usually begins with what went wrong.
      const whole = stack.startsWith(text) ? stack : stack ? `${text}\n${stack}` : text;
      return { script, level: 'error', text: whole.trimEnd() + cut, line, column };
    }
  }
}

function sent({ json, data, dataSize }: Extract<FridaMessage, { kind: 'send' }>, cut: string): string {
  if (data === null) return json + cut;
  const bytes = Buffer.from(data.slice(0, SHOWN_BYTES * 2), 'base64').subarray(0, SHOWN_BYTES);
  const hex = bytes.toString('hex').replace(/..(?=.)/g, '$& ');
  const binary = `[${dataSize.toLocaleString('en-US')} bytes${hex && ': '}${hex}${dataSize > bytes.length ? ' …' : ''}]`;
  return json && json !== 'null' ? `${json}${cut} ${binary}` : binary;
}
