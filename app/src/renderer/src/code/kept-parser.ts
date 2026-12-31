import { Parser, type Input, type PartialParse, type Tree, type TreeFragment } from '@lezer/common';

/** Trees kept: as many as the tabs that one goes back and forth between. */
const MAX_KEPT = 12;
/** And as much code, whatever the tabs: it stays when its APK is closed. */
const MAX_CHARS = 4_000_000;

/**
 * A parser that keeps what it read of the last texts (#124). A tab shown again is a new state of
 * the editor, which would read all of its code again: with a very long class, that held the window
 * for 60 to 80 ms each time.
 *
 * Only for a parser whose tree depends on nothing but the text, as Lezer's; not for those of
 * `StreamLanguage`, which leave out what is far from the screen.
 */
export class KeptParser extends Parser {
  /** By text; the last used go last. `to` is how far it was read. */
  readonly #kept = new Map<string, { readonly tree: Tree; readonly to: number }>();
  readonly #parser: Parser;

  constructor(parser: Parser) {
    super();
    this.#parser = parser;
  }

  override createParse(
    input: Input,
    fragments: readonly TreeFragment[],
    ranges: readonly { from: number; to: number }[],
  ): PartialParse {
    const parse = this.#parser.createParse(input, fragments, ranges);
    const [range] = ranges;
    if (ranges.length !== 1 || range?.from !== 0 || range.to !== input.length) return parse;
    const text = input.read(0, input.length);
    const kept = this.#kept.get(text);
    // Given once, it comes back as a fragment: from there on, it is read.
    if (kept && !fragments.some((f) => f.tree === kept.tree || f.to >= kept.to)) {
      this.#keep(text, kept.tree, kept.to);
      return {
        parsedPos: kept.to,
        stoppedAt: kept.to < input.length ? kept.to : null,
        stopAt: () => undefined,
        advance: () => kept.tree,
      };
    }
    return {
      get parsedPos() {
        return parse.parsedPos;
      },
      get stoppedAt() {
        return parse.stoppedAt;
      },
      stopAt: (pos) => {
        parse.stopAt(pos);
      },
      advance: () => {
        const tree = parse.advance();
        if (tree) this.#keep(text, tree, parse.stoppedAt ?? input.length);
        return tree;
      },
    };
  }

  #keep(text: string, tree: Tree, to: number): void {
    // One too long would take the place of all the others.
    if (text.length > MAX_CHARS) return;
    if (to < (this.#kept.get(text)?.to ?? 0)) return;
    this.#kept.delete(text);
    this.#kept.set(text, { tree, to });
    let chars = 0;
    for (const kept of this.#kept.keys()) chars += kept.length;
    for (const oldest of this.#kept.keys()) {
      if (this.#kept.size <= MAX_KEPT && chars <= MAX_CHARS) break;
      this.#kept.delete(oldest);
      chars -= oldest.length;
    }
  }
}
