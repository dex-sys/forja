// The notes and bookmarks as the editor draws them (S3-05, S3-04). A note goes after the end of its
// line, as IDA does, with a mark beside the line's number; a bookmark is a flag left of the number.
// Widgets and a gutter, so the code's text and positions are those of the code.
import { RangeSet, StateEffect, StateField, type Extension, type Text } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  gutter,
  GutterMarker,
  gutterLineClass,
  WidgetType,
  type DecorationSet,
} from '@codemirror/view';
import type { Bookmark, Note } from '@shared/project-file';
import { strings } from '../strings';
import { codeLabel, EDITOR_SPECIALS } from '../ui/odd-chars';

/** A note and where the code on screen shows it. */
export interface PlacedNote {
  readonly note: Note;
  /** The first character of its line that is not a space. */
  readonly start: number;
  /** False: the view does not write what the note is on. */
  readonly exact: boolean;
}

/** A bookmark and where the code on screen shows it; as `PlacedNote`. */
export interface PlacedBookmark {
  readonly bookmark: Bookmark;
  readonly start: number;
  readonly exact: boolean;
}

/** The most of a note drawn on its line. */
export const MAX_SHOWN = 120;

/** What cannot be seen, or moves what is around it, written by its code. */
export const written = (text: string): string =>
  text.replace(EDITOR_SPECIALS, (c) => (c === '\t' ? c : codeLabel(c.codePointAt(0) ?? 0)));

/** The first line of a note, cut if long. */
export function shownText(text: string): string {
  const [first = '', ...rest] = text.split('\n');
  const points = Array.from(written(first.slice(0, MAX_SHOWN * 2)));
  const cut = rest.length > 0 || first.length > MAX_SHOWN * 2 || points.length > MAX_SHOWN;
  return cut ? `${points.slice(0, MAX_SHOWN).join('')}…` : points.join('');
}

/** The whole note, its lines apart. */
const wholeText = (text: string): string => text.split('\n').map(written).join('\n');

const SVG = 'http://www.w3.org/2000/svg';

function svgIcon(className: string, paths: readonly string[]): SVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

class NoteWidget extends WidgetType {
  constructor(
    readonly placed: PlacedNote,
    readonly onOpen: (placed: PlacedNote) => void,
  ) {
    super();
  }

  override eq(other: NoteWidget): boolean {
    const a = this.placed;
    const b = other.placed;
    return a.note.id === b.note.id && a.note.text === b.note.text && a.exact === b.exact;
  }

  toDOM(): HTMLElement {
    const { note, exact } = this.placed;
    const box = document.createElement('span');
    box.className = exact ? 'cm-note' : 'cm-note cm-note-nearest';
    box.title = exact ? wholeText(note.text) : `${strings.notes.nearest}\n${wholeText(note.text)}`;
    const text = document.createElement('span');
    text.className = 'cm-note-text';
    text.textContent = shownText(note.text);
    // A sheet with a folded corner; dashed for a note that is not on its exact line.
    box.append(svgIcon('cm-note-icon', ['M2.5 2.5h11v7l-4 4h-7z', 'M13.5 9.5h-4v4']), text);
    // The caret stays where it was.
    box.addEventListener('mousedown', (e) => {
      e.preventDefault();
    });
    box.addEventListener('click', () => {
      this.onOpen(this.placed);
    });
    return box;
  }
}

class HasNote extends GutterMarker {
  override elementClass = 'cm-has-note';
}
const hasNote = new HasNote();

export const setNotes = StateEffect.define<readonly PlacedNote[]>();

interface Drawn {
  readonly notes: readonly PlacedNote[];
  readonly decorations: DecorationSet;
  readonly gutter: RangeSet<GutterMarker>;
}

function draw(doc: Text, notes: readonly PlacedNote[], onOpen: (p: PlacedNote) => void): Drawn {
  const inside = notes.filter((n) => n.start <= doc.length);
  const lines = new Set(inside.map((n) => doc.lineAt(n.start).from));
  return {
    notes: inside,
    decorations: Decoration.set(
      inside.map((n) =>
        Decoration.widget({ widget: new NoteWidget(n, onOpen), side: 1 }).range(
          doc.lineAt(n.start).to,
        ),
      ),
      true,
    ),
    gutter: RangeSet.of(
      [...lines].map((from) => hasNote.range(from)),
      true,
    ),
  };
}

/** Draws what `setNotes` puts in; a click on one calls `onOpen`. */
export function noteMarks(onOpen: (placed: PlacedNote) => void): Extension {
  const field = StateField.define<Drawn>({
    create: (state) => draw(state.doc, [], onOpen),
    update(value, tr) {
      for (const e of tr.effects) if (e.is(setNotes)) value = draw(tr.state.doc, e.value, onOpen);
      return value;
    },
    provide: (f) => [
      EditorView.decorations.from(f, (v) => v.decorations),
      gutterLineClass.from(f, (v) => v.gutter),
    ],
  });
  return field;
}

/** A ribbon: filled on its exact line, dashed outline on the nearest one. */
class Flag extends GutterMarker {
  constructor(
    readonly title: string,
    readonly exact: boolean,
  ) {
    super();
  }

  override eq(other: GutterMarker): boolean {
    return other instanceof Flag && other.title === this.title && other.exact === this.exact;
  }

  override toDOM(): HTMLElement {
    const box = document.createElement('span');
    box.className = this.exact ? 'cm-bookmark' : 'cm-bookmark cm-bookmark-nearest';
    box.title = this.title;
    box.append(svgIcon('cm-bookmark-icon', ['M4 2h8v12l-4-3.5L4 14z']));
    return box;
  }
}

/** Holds the column's width while no line has a flag. */
class Spacer extends GutterMarker {
  override toDOM(): HTMLElement {
    const box = document.createElement('span');
    box.append(svgIcon('cm-bookmark-icon', []));
    return box;
  }
}

export const setBookmarks = StateEffect.define<readonly PlacedBookmark[]>();

/** One flag for a line; of several bookmarks there, it says all their names. */
function flags(doc: Text, placed: readonly PlacedBookmark[]): RangeSet<GutterMarker> {
  const lines = new Map<number, PlacedBookmark[]>();
  for (const p of placed) {
    if (p.start > doc.length) continue;
    const { from } = doc.lineAt(p.start);
    const there = lines.get(from);
    if (there) there.push(p);
    else lines.set(from, [p]);
  }
  return RangeSet.of(
    [...lines].map(([from, there]) => {
      const exact = there.some((p) => p.exact);
      const names = there.flatMap((p) => (p.bookmark.name ? [written(p.bookmark.name)] : []));
      const title = names.length
        ? strings.bookmarks.named(names.join(', '))
        : strings.bookmarks.mark;
      return new Flag(exact ? title : `${title}\n${strings.notes.nearest}`, exact).range(from);
    }),
    true,
  );
}

/** The column of flags left of the line numbers; a press on a line of it calls `onToggle`. */
export function bookmarkGutter(onToggle: (pos: number) => void): Extension {
  const field = StateField.define<RangeSet<GutterMarker>>({
    create: () => RangeSet.empty,
    update(value, tr) {
      for (const e of tr.effects) if (e.is(setBookmarks)) value = flags(tr.state.doc, e.value);
      return value;
    },
  });
  return [
    field,
    gutter({
      class: 'cm-bookmarks',
      markers: (view) => view.state.field(field),
      initialSpacer: () => new Spacer(),
      domEventHandlers: {
        mousedown(view, line, event) {
          if (!(event instanceof MouseEvent) || event.button !== 0) return false;
          event.preventDefault();
          // Under the code the editor gives its last line, which was not what was pressed.
          if (event.clientY <= view.documentTop + line.bottom) onToggle(line.from);
          return true;
        },
      },
    }),
  ];
}
