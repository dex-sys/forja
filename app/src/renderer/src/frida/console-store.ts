// The console of a live session (S5-06), outside React: it goes on while its tab is behind. Its text
// is an editor's document, which draws only what is on screen however long it is.
import { EditorState, Text, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { MAX_CONSOLE_LINES, type ConsoleBatch, type ConsoleLine } from '@shared/frida';
import {
  isFiltered,
  NO_FILTER,
  passes,
  shownLine,
  type ConsoleFilter,
  type ShownLine,
} from './console-text';

export interface ConsoleSnapshot {
  readonly filter: ConsoleFilter;
  readonly total: number;
  readonly shown: number;
  /** The oldest ones, that are not kept any more. */
  readonly gone: number;
  /** The scripts that have said something, to choose from. */
  readonly scripts: ReadonlyMap<string, string>;
}

/** A line of the document's, that ends (its line break too) at `end` of all that was ever put in. */
interface Placed {
  readonly line: ConsoleLine;
  readonly end: number;
}

/** What the window keeps in characters, over the number of lines. */
const MAX_CHARS = 32 * 1024 * 1024;

export class ConsoleStore {
  readonly #listeners = new Set<() => void>();
  readonly #max: number;
  #lines: ConsoleLine[] = [];
  #placed: Placed[] = [];
  /** How much was taken off the top of the document since `#placed` began to count. */
  #base = 0;
  #state = EditorState.create();
  #view: EditorView | null = null;
  /** The last line is on screen: the next ones are followed. */
  follow = true;
  #snapshot: ConsoleSnapshot = {
    filter: NO_FILTER,
    total: 0,
    shown: 0,
    gone: 0,
    scripts: new Map(),
  };

  constructor(max = MAX_CONSOLE_LINES) {
    this.#max = max;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): ConsoleSnapshot => this.#snapshot;

  #set(change: Partial<ConsoleSnapshot>): void {
    this.#snapshot = {
      ...this.#snapshot,
      total: this.#lines.length,
      shown: this.#placed.length,
      ...change,
    };
    for (const listener of this.#listeners) listener();
  }

  /** Draws it in `parent`, until `stop`. */
  show(parent: ShadowRoot, extensions: Extension): { readonly view: EditorView; readonly stop: () => void } {
    this.#state = EditorState.create({
      doc: this.#state.doc,
      selection: this.#state.selection,
      extensions,
    });
    const view = new EditorView({
      parent,
      root: parent,
      state: this.#state,
      ...(this.follow ? { scrollTo: this.#toEnd(this.#state.doc.length) } : {}),
    });
    this.#view = view;
    const stop = () => {
      this.#state = view.state;
      this.#view = null;
      view.destroy();
    };
    return { view, stop };
  }

  get doc(): Text {
    return (this.#view?.state ?? this.#state).doc;
  }

  #toEnd(length: number) {
    return EditorView.scrollIntoView(length, { y: 'end' });
  }

  #change(changes: readonly { from: number; to?: number; insert?: Text }[], length: number): void {
    if (this.#view) {
      this.#view.dispatch({ changes, ...(this.follow ? { effects: this.#toEnd(length) } : {}) });
    } else this.#state = this.#state.update({ changes }).state;
  }

  /** What each line takes in the document: they are joined by line breaks. */
  #place(lines: readonly ConsoleLine[]): Text {
    const texts: string[] = [];
    let end = this.#placed.at(-1)?.end ?? this.#base;
    for (const line of lines) {
      const { text } = shownLine(line);
      end += text.length + 1;
      this.#placed.push({ line, end });
      if (text.includes('\n')) texts.push(...text.split('\n'));
      else texts.push(text);
    }
    return texts.length > 0 ? Text.of(texts) : Text.empty;
  }

  add({ lines, lost }: ConsoleBatch): void {
    if (lines.length === 0 && lost === 0) return;
    let scripts = this.#snapshot.scripts;
    for (const { script } of lines) {
      if (script && scripts.get(script.id) !== script.file) {
        scripts = new Map(scripts).set(script.id, script.file);
      }
    }
    const changes: { from: number; to?: number; insert?: Text }[] = [];
    const before = this.doc.length;
    let length = before;
    const gone = this.#trim(lines.length);
    if (gone.chars > 0) {
      // The last one has no line break after it.
      const to = Math.min(gone.chars, before);
      changes.push({ from: 0, to });
      length -= to;
    }
    this.#lines.push(...lines);
    const alone = this.#placed.length === 0;
    const fresh = lines.filter(passes(this.#snapshot.filter));
    if (fresh.length > 0) {
      const text = this.#place(fresh);
      const insert = alone ? text : Text.of(['', '']).append(text);
      changes.push({ from: before, insert });
      length += insert.length;
    }
    if (changes.length > 0) this.#change(changes, length);
    this.#set({ scripts, gone: this.#snapshot.gone + gone.lines + lost });
  }

  /** The oldest go to make room for `coming`; how many, and what they took of the document. */
  #trim(coming: number): { readonly lines: number; readonly chars: number } {
    let over = Math.max(0, this.#lines.length + coming - this.#max);
    if (over === 0 && this.doc.length > MAX_CHARS) over = Math.ceil(this.#lines.length / 10);
    if (over === 0) return { lines: 0, chars: 0 };
    // Some more, so that it is not done for each batch.
    const lines = Math.min(this.#lines.length, over + Math.floor(this.#max / 100));
    const old = new Set(this.#lines.slice(0, lines));
    this.#lines = this.#lines.slice(lines);
    let n = 0;
    while (n < this.#placed.length) {
      const placed = this.#placed[n];
      if (!placed || !old.has(placed.line)) break;
      n++;
    }
    const base = this.#placed[n - 1]?.end ?? this.#base;
    const chars = base - this.#base;
    this.#placed = this.#placed.slice(n);
    this.#base = base;
    return { lines, chars };
  }

  setFilter(change: Partial<ConsoleFilter>): void {
    const filter = { ...this.#snapshot.filter, ...change };
    this.#placed = [];
    this.#base = 0;
    const text = this.#place(this.#lines.filter(passes(filter)));
    this.follow = true;
    this.#change([{ from: 0, to: this.doc.length, insert: text }], text.length);
    this.#set({ filter });
  }

  clear(): void {
    this.#lines = [];
    this.#placed = [];
    this.#base = 0;
    this.follow = true;
    this.#change([{ from: 0, to: this.doc.length }], 0);
    this.#set({ gone: 0, scripts: new Map() });
    // It would hide what comes next, and there is nothing left to see why.
    if (isFiltered(this.#snapshot.filter)) this.#set({ filter: NO_FILTER });
  }

  /** The line at a place of the document, and where it begins. */
  at(pos: number): { readonly from: number; readonly line: ConsoleLine; readonly shown: ShownLine } | null {
    const i = this.#indexAt(pos);
    const placed = this.#placed[i];
    if (!placed) return null;
    const from = (this.#placed[i - 1]?.end ?? this.#base) - this.#base;
    return { from, line: placed.line, shown: shownLine(placed.line) };
  }

  #indexAt(pos: number): number {
    let low = 0;
    let high = this.#placed.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if ((this.#placed[mid]?.end ?? 0) - this.#base > pos) high = mid;
      else low = mid + 1;
    }
    return low;
  }

  /** Those between two places of the document. */
  *between(from: number, to: number): Generator<{ readonly from: number; readonly shown: ShownLine }> {
    for (let i = this.#indexAt(from); i < this.#placed.length; i++) {
      const placed = this.#placed[i];
      const start = (this.#placed[i - 1]?.end ?? this.#base) - this.#base;
      if (!placed || start > to) return;
      yield { from: start, shown: shownLine(placed.line) };
    }
  }
}
