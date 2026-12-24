import { Pencil, Search, Trash2, X } from 'lucide-react';
import {
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  Button as AriaButton,
  Collection,
  Tree,
  TreeItem,
  TreeItemContent,
  Virtualizer,
  type Key,
} from 'react-aria-components';
import type { Bookmark, Note } from '@shared/project-file';
import type { NodeDescription } from '@shared/protocol';
import { formatCount } from '../format';
import { shownText } from '../code/code-marks';
import { GroupContent, RESULT_LAYOUT, ResultRow } from '../code/ResultRows';
import { anchorKey } from '../project/edits';
import { TreeLayout } from '../project/tree/tree-layout';
import { matches } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { cx, iconProps } from '../ui/cx';
import { isGlyphKind, KindGlyph } from '../ui/KindGlyph';
import { OddName } from '../ui/OddName';
import { Segmented } from '../ui/Segmented';
import { TextField } from '../ui/TextField';
import { treeClass } from '../ui/TreeRow';
import { onSaveDrafts } from './drafts';
import { NoteBox } from './NoteBox';
import { memberName, rowName } from './names';
import { listMarks, type Mark, type MarkGroup, type MarkRow } from './list';
import type { MarksSnapshot, MarksStore } from './store';
import styles from './MarksPanel.module.css';

export type MarksSide = 'notes' | 'bookmarks';

/** How many rows the list takes at once, and then in each frame: no frame over 50 ms. */
const FIRST_ROWS = 20;
const MORE_ROWS = 100;

const SIDES = (['notes', 'bookmarks'] as const).map((id) => ({
  id,
  label: strings[id].side,
  hint: strings[id].showSide,
}));

/** What a row says of its mark, and in which font. */
interface Said {
  readonly text: string;
  /** A line of the code. */
  readonly code: boolean;
}

/** A note's first line; a bookmark's name, or else the line it is on if it has been on screen. */
function saidOf(mark: Mark, lines: MarksSnapshot['lines']): Said {
  if ('text' in mark) return { text: shownText(mark.text), code: false };
  if (mark.name) return { text: shownText(mark.name), code: false };
  const line = lines.get(anchorKey(mark.node, mark.offset));
  return { text: line ? shownText(line.text) : '', code: true };
}

/** The whole of what the filter searches. */
const searched = (mark: Mark, lines: MarksSnapshot['lines'] | null): string =>
  'text' in mark
    ? mark.text
    : (mark.name ?? lines?.get(anchorKey(mark.node, mark.offset))?.text ?? '');

/** What the box of a row writes over: a note's text, or a bookmark's name. */
const written = (mark: Mark): string => ('text' in mark ? mark.text : (mark.name ?? ''));

/** The groups that hold the first `room` marks, the last one cut. */
function firstRows<G extends { readonly count: number; readonly children: readonly unknown[] }>(
  groups: readonly G[],
  room: number,
): G[] {
  let left = room;
  const taken: G[] = [];
  for (const group of groups) {
    if (left <= 0) break;
    const children = group.children.slice(0, left);
    left -= children.length;
    taken.push(children.length === group.count ? group : { ...group, children });
  }
  return taken;
}

interface MarksPanelProps {
  readonly store: MarksStore;
  readonly side: MarksSide;
  readonly onSide: (side: MarksSide) => void;
  /** Show the code a note or a bookmark is on. */
  readonly onOpen: (mark: Mark, found: NodeDescription) => void;
  /** Esc: the focus goes back to the code; the panel stays. */
  readonly onLeave: () => void;
  readonly onClose: () => void;
}

interface EntryRow {
  readonly id: string;
  readonly entry: MarkRow;
  readonly said: Said;
  readonly children: readonly Row[];
}

interface GroupRow {
  readonly id: string;
  readonly name: string;
  readonly where: string;
  readonly kind: string;
  readonly count: number;
  readonly children: readonly Row[];
}

type Row = GroupRow | EntryRow;

/**
 * Every note (S3-05) or bookmark (S3-04) of the project, by class and in the order of the code.
 * Enter or a click shows one in the code, F2 edits the note or names the bookmark, and Delete
 * deletes it.
 */
export function MarksPanel({ store, side, onSide, onOpen, onLeave, onClose }: MarksPanelProps) {
  // Deferred: going through thousands of rows again is cut into slices, between which the keys
  // are answered.
  const { edits, names, lines, failed, unread, unreadBookmarks } = useDeferredValue(
    useSyncExternalStore(store.subscribe, store.snapshot),
  );
  const words = strings[side];
  const marks: readonly Mark[] = side === 'notes' ? edits.notes : edits.bookmarks;
  const skipped = side === 'notes' ? unread : unreadBookmarks;
  const [queries, setQueries] = useState({ notes: '', bookmarks: '' });
  const query = queries[side];
  const [collapsed, setCollapsed] = useState<ReadonlySet<Key>>(new Set());
  // The one being edited, and where its row is.
  const [editing, setEditing] = useState<{ readonly id: string; readonly top: number } | null>(null);
  const panel = useRef<HTMLElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const draft = useRef<{ readonly mark: Mark; text: string } | null>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void store.describe(marks.map((m) => m.node));
  }, [store, marks]);

  // The lines seen matter to the list only while it is filtered by them.
  const filtered = query.trim() === '' ? null : lines;
  const listed = useMemo(
    () => listMarks(marks, names, query, (mark) => searched(mark, filtered)),
    [marks, names, query, filtered],
  );
  // What says the same as before is the same object, so it is not drawn again.
  const [kept] = useState(() => ({
    rows: new WeakMap<Mark, EntryRow>(),
    groups: new WeakMap<MarkGroup, GroupRow>(),
  }));
  const every = useMemo(
    () =>
      listed.groups.map((group) => {
        const children = group.rows.map((entry) => {
          const said = saidOf(entry.mark, lines);
          const was = kept.rows.get(entry.mark);
          if (was?.said.text === said.text && was.entry.found === entry.found) return was;
          const row = { id: `mark:${entry.mark.id}`, entry, said, children: [] };
          kept.rows.set(entry.mark, row);
          return row;
        });
        const was = kept.groups.get(group);
        if (was?.children.every((row, i) => row === children[i])) return was;
        const { id, name, where, kind } = group;
        const row = { id, name, where, kind, count: children.length, children };
        kept.groups.set(group, row);
        return row;
      }),
    [listed, lines, kept],
  );
  // A long list is taken in steps; the rows already there are the same objects, so they cost
  // nothing again.
  const [room, setRoom] = useState(0);
  const total = every.reduce((sum, group) => sum + group.count, 0);
  useEffect(() => {
    if (room >= total) return;
    const frame = requestAnimationFrame(() => {
      setRoom((now) => (now === 0 ? FIRST_ROWS : now + MORE_ROWS));
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [room, total]);
  const rows = useMemo<Row[]>(() => firstRows(every, room), [every, room]);
  const expanded = useMemo(
    () => new Set(rows.map((r) => r.id).filter((id) => !collapsed.has(id))),
    [rows, collapsed],
  );

  /** Puts the focus on a mark's row, or the first; the list draws it a frame or two later. */
  const focusRow = (key?: string) => {
    let tries = 0;
    const attempt = () => {
      // Opening, and the user is on a row already, or elsewhere.
      if (key === undefined && document.activeElement !== panel.current) return;
      const all = list.current?.querySelectorAll<HTMLElement>('[role=row][data-key]') ?? [];
      const row = [...all].find((r) => r.dataset.key === key) ?? (key === undefined ? all[0] : undefined);
      if (row) row.focus();
      else if (++tries < 10) requestAnimationFrame(attempt);
      else panel.current?.focus();
    };
    requestAnimationFrame(attempt);
  };

  // Opened, or turned to the other side by its keys: the first row takes the focus, or the panel
  // while there is none. Turned with the buttons above, the focus stays on them.
  const ready = !listed.loading && (total === 0 || room > 0);
  const landed = useRef<MarksSide | null>(null);
  useEffect(() => {
    if (failed) panel.current?.focus();
  }, [failed]);
  useEffect(() => {
    if (!ready || landed.current === side) return;
    landed.current = side;
    if (document.activeElement?.closest('[data-sides]')) return;
    panel.current?.focus();
    if (marks.length) focusRow();
  }, [ready, side, marks.length]);

  const entries = new Map<string, MarkRow>(
    listed.groups.flatMap((g) => g.rows.map((e) => [`mark:${e.mark.id}`, e] as const)),
  );
  const open = (key: Key) => {
    const entry = entries.get(String(key));
    if (entry?.found) onOpen(entry.mark, entry.found);
  };
  const save = (mark: Mark, text: string): boolean =>
    'text' in mark ? store.write(mark, text) : store.nameBookmark(mark, text);
  /** Closes the box. What was written in it is saved, as nothing says to drop it. */
  const keepDraft = () => {
    const now = draft.current;
    draft.current = null;
    setEditing(null);
    if (now && now.text !== written(now.mark) && now.text.trim() !== '') save(now.mark, now.text);
  };
  const edit = (key: string) => {
    const entry = entries.get(key);
    if (entry && entry.mark.id === draft.current?.mark.id) {
      box.current?.querySelector('textarea')?.focus();
      return;
    }
    const row = [...(list.current?.querySelectorAll<HTMLElement>('[role=row][data-key]') ?? [])].find(
      (r) => r.dataset.key === key,
    );
    const around = panel.current?.getBoundingClientRect();
    if (!entry || !around) return;
    const top = row ? row.getBoundingClientRect().top - around.top : 0;
    keepDraft();
    draft.current = { mark: entry.mark, text: written(entry.mark) };
    setEditing({ id: entry.mark.id, top });
  };
  const remove = (id: string) => {
    // The focus goes to the row that takes its place.
    const keys: string[] = [...entries.keys()];
    const at = keys.indexOf(`mark:${id}`);
    const next = keys[at + 1] ?? keys[at - 1];
    if (draft.current?.mark.id === id) {
      draft.current = null;
      setEditing(null);
    }
    if (side === 'notes') store.delete(id);
    else store.removeBookmark(id);
    if (next !== undefined) focusRow(next);
    else panel.current?.focus();
  };

  // The rows drawn keep their buttons: what these do is looked up when pressed.
  const rowActions = useRef({ edit, remove });
  useLayoutEffect(() => {
    rowActions.current = { edit, remove };
  });
  const renderRow = (row: Row) => {
    if (!('entry' in row)) {
      return (
        <TreeItem id={row.id} textValue={row.name} hasChildItems className={treeClass.row}>
          <TreeItemContent>
            {({ level }) => (
              <GroupContent
                level={level}
                glyph={isGlyphKind(row.kind) ? <KindGlyph kind={row.kind} /> : null}
                name={row.name}
                where={row.where}
                count={formatCount(row.count)}
              />
            )}
          </TreeItemContent>
          <Collection items={row.children}>{renderRow}</Collection>
        </TreeItem>
      );
    }
    const { mark, found } = row.entry;
    const { text, code } = row.said;
    const member = rowName(mark.node, found);
    const spoken = memberName(mark.node, found);
    return (
      <TreeItem
        id={row.id}
        textValue={text ? `${member}: ${text}` : member}
        className={treeClass.row}
      >
        <TreeItemContent>
          {({ level }) => (
            <ResultRow level={level}>
              <span className={styles.indent} />
              <span className={cx(styles.member, 'ident')}>
                <OddName text={member} />
              </span>
              <span className={cx(styles.text, code && 'ident')}>{text}</span>
              <span className={cx(styles.rowActions)}>
                <AriaButton
                  className={cx(styles.rowButton)}
                  aria-label={words.edit(spoken)}
                  onPress={() => {
                    rowActions.current.edit(row.id);
                  }}
                >
                  <Pencil {...iconProps} size={13} />
                </AriaButton>
                <AriaButton
                  className={cx(styles.rowButton)}
                  aria-label={words.remove(spoken)}
                  onPress={() => {
                    rowActions.current.remove(mark.id);
                  }}
                >
                  <Trash2 {...iconProps} size={13} />
                </AriaButton>
              </span>
            </ResultRow>
          )}
        </TreeItemContent>
      </TreeItem>
    );
  };

  const edited: Note | Bookmark | undefined = editing
    ? marks.find((m) => m.id === editing.id)
    : undefined;
  // A press elsewhere closes a box with nothing new in it, as in the code.
  useEffect(() => {
    if (!editing) return;
    const onPress = (e: PointerEvent) => {
      if (box.current?.contains(e.target as Node)) return;
      const now = draft.current;
      if (!now || now.text === written(now.mark)) {
        draft.current = null;
        setEditing(null);
      }
    };
    window.addEventListener('pointerdown', onPress, true);
    return () => {
      window.removeEventListener('pointerdown', onPress, true);
    };
  }, [editing]);
  // Its mark is not there any more (undone, the file was read again, or the panel shows the other
  // side), the panel goes, or the project is about to close or to be saved.
  const keep = useRef(keepDraft);
  useLayoutEffect(() => {
    keep.current = keepDraft;
  });
  const gone = editing !== null && !edited;
  useEffect(() => {
    if (gone) keep.current();
  }, [gone]);
  useEffect(() => {
    const saveNow = () => {
      keep.current();
    };
    const forget = onSaveDrafts(saveNow);
    return () => {
      forget();
      saveNow();
    };
  }, []);
  const closeEditor = () => {
    const id = editing?.id;
    draft.current = null;
    setEditing(null);
    if (id !== undefined) focusRow(`mark:${id}`);
  };

  return (
    <section
      ref={panel}
      tabIndex={-1}
      className={cx(styles.panel)}
      data-area="usages"
      aria-label={words.side}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.repeat || e.nativeEvent.defaultPrevented) return;
        if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        onLeave();
      }}
    >
      <header className={cx(styles.head)}>
        <h2 className="visually-hidden">{words.side}</h2>
        <div data-sides>
          <Segmented
            label={strings.marks.sides}
            options={SIDES}
            selected={side}
            onChange={onSide}
          />
        </div>
        <div className={cx(styles.filter)}>
          <TextField
            label={words.filter}
            hideLabel
            placeholder={words.placeholder}
            value={query}
            onChange={(value) => {
              setQueries({ ...queries, [side]: value });
            }}
            icon={<Search {...iconProps} size={14} />}
          />
        </div>
        <AriaButton className={cx(styles.close)} aria-label={words.closePanel} onPress={onClose}>
          <X {...iconProps} size={14} />
        </AriaButton>
      </header>
      {marks.length === 0 ? (
        <p className={cx(styles.hint)}>{words.empty}</p>
      ) : listed.loading && failed ? (
        <div role="alert" className={cx(styles.failed)}>
          <p>{words.failed}</p>
          <Button
            onPress={() => {
              store.retry();
            }}
          >
            {strings.notes.again}
          </Button>
        </div>
      ) : listed.loading ? (
        <p className={cx(styles.hint)}>{words.loading}</p>
      ) : total === 0 ? (
        <p className={cx(styles.hint)}>{words.noMatch(query)}</p>
      ) : (
        <div
          className={cx(styles.list)}
          onKeyDownCapture={(e) => {
            const key = (e.target as Element).closest<HTMLElement>('[role=row]')?.dataset.key;
            if (!key || !entries.has(key)) return;
            const native = e.nativeEvent;
            if (matches(native, 'markEdit')) edit(key);
            else if (matches(native, 'markDelete')) remove(key.slice('mark:'.length));
            else return;
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          <Virtualizer layout={TreeLayout} layoutOptions={RESULT_LAYOUT}>
            <Tree
              key={side}
              ref={list}
              aria-label={words.list}
              escapeKeyBehavior="none"
              className={cx(treeClass.tree, styles.tree)}
              items={rows}
              selectionMode="single"
              selectionBehavior="replace"
              expandedKeys={expanded}
              onExpandedChange={(keys) => {
                setCollapsed(new Set(rows.map((r) => r.id).filter((id) => !keys.has(id))));
              }}
              onAction={open}
            >
              {renderRow}
            </Tree>
          </Virtualizer>
        </div>
      )}
      <p className={cx(styles.foot)} role="status">
        {words.count(marks.length)}
        {skipped > 0 && ` ${words.unread(skipped)}`}
      </p>
      {edited && editing && (
        <NoteBox
          ref={box}
          kind={side === 'notes' ? 'note' : 'bookmark'}
          onDraft={(text) => {
            if (draft.current) draft.current.text = text;
          }}
          key={edited.id}
          member={memberName(edited.node, names.get(edited.node))}
          text={written(edited)}
          isNew={false}
          style={{ left: 32, top: Math.max(0, editing.top - 80) }}
          onSave={(text) => {
            if (!save(edited, text)) return false;
            // A note saved empty is gone; a bookmark only loses its name.
            if ('text' in edited && text.trim() === '') {
              draft.current = null;
              setEditing(null);
              panel.current?.focus();
            } else closeEditor();
            return true;
          }}
          {...(side === 'notes' && {
            onDelete: () => {
              draft.current = null;
              setEditing(null);
              remove(edited.id);
            },
          })}
          onCancel={closeEditor}
        />
      )}
    </section>
  );
}
