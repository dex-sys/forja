import { Search } from 'lucide-react';
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import {
  Autocomplete,
  Dialog,
  Heading,
  Input,
  Label,
  ListBox,
  ListBoxItem,
  Modal,
  ModalOverlay,
  TextField,
} from 'react-aria-components';
import type { SymbolHit } from '@shared/protocol';
import { MAX_SYMBOL_QUERY } from '@shared/code';
import { keysOf, shortcut } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { cx, iconProps } from '../ui/cx';
import { Shortcut } from '../ui/Kbd';
import { KindGlyph } from '../ui/KindGlyph';
import styles from './GoToSymbol.module.css';
import { deepActiveElement } from '../ui/focus';
import { freshHits, useSymbolSearch } from './symbol-search';
import { spansOf } from '../ui/odd-chars';
import { OddName } from '../ui/OddName';

function HitRow({ hit }: { readonly hit: SymbolHit }) {
  const owner = hit.owner === '' ? strings.goTo.defaultPackage : hit.owner;
  return (
    <ListBoxItem
      id={hit.id}
      value={hit}
      textValue={[hit.name, hit.detail, owner].filter(Boolean).join(' ')}
      className={cx(styles.item)}
    >
      <KindGlyph kind={hit.kind} />
      <span className={cx(styles.name)}>
        <OddName
              text={hit.name}
              matches={hit.byOriginal ? [] : spansOf(hit.marks)}
              matchClass={cx(styles.match)}
            />
        {hit.detail && (
          <span className={cx(styles.detail)}>
            <OddName text={hit.detail} />
          </span>
        )}
      </span>
      {hit.original != null && (
        <span className={cx(styles.original)}>
          {strings.goTo.inApk}{' '}
          <span className={cx(styles.originalName)}>
            <OddName
                  text={hit.original}
                  matches={hit.byOriginal ? spansOf(hit.marks) : []}
                  matchClass={cx(styles.match)}
                />
          </span>
        </span>
      )}
      <span className={cx(styles.owner)}>
        <OddName text={owner} />
      </span>
    </ListBoxItem>
  );
}

/** What goes under the list: why it is empty, or that there is more. */
function Note({ search }: { readonly search: ReturnType<typeof useSymbolSearch> }) {
  switch (search.kind) {
    case 'empty':
      return (
        <p className={cx(styles.note)}>
          {strings.goTo.hint} <code className={cx(styles.example)}>{strings.goTo.hintQuery}</code>{' '}
          <span aria-hidden="true">→</span>{' '}
          <code className={cx(styles.example)}>{strings.goTo.hintFinds}</code>
        </p>
      );
    case 'searching':
      return null;
    case 'failed':
      return (
        <p className={cx(styles.note)} role="alert">
          {strings.goTo.failed(search.message)}
        </p>
      );
    case 'done':
      if (search.result.hits.length === 0) {
        return <p className={cx(styles.note)}>{strings.goTo.none(search.query)}</p>;
      }
      return search.result.more ? (
        <p className={cx(styles.note)}>{strings.goTo.more(search.result.hits.length)}</p>
      ) : null;
  }
}

/** The box itself, mounted while open: it starts empty each time. */
function GoToBox({ onPick }: { readonly onPick: (hit: SymbolHit) => void }) {
  const [query, setQuery] = useState('');
  const search = useSymbolSearch(query);
  const hits = search.kind === 'done' && query.trim().length > 0 ? search.result.hits : [];
  // Enter before the answer for the letters typed: the query it waits for, to open its first hit.
  const [waitingFor, setWaitingFor] = useState<string | null>(null);
  const fresh = freshHits(search, query);
  const first = waitingFor === query.trim() ? fresh?.[0] : undefined;
  // Once: the box may render again before it goes, with a new onPick.
  const picked = useRef(false);
  useEffect(() => {
    if (!first || picked.current) return;
    picked.current = true;
    onPick(first);
  }, [first, onPick]);
  return (
    <Dialog className={cx(styles.dialog)} aria-label={strings.goTo.title}>
      <Heading slot="title" className="visually-hidden">
        {strings.goTo.title}
      </Heading>
      <Autocomplete inputValue={query} onInputChange={setQuery}>
        <TextField className={cx(styles.field)} maxLength={MAX_SYMBOL_QUERY} autoFocus>
          <Label className="visually-hidden">{strings.goTo.inputLabel}</Label>
          <Search {...iconProps} className={cx(styles.icon)} />
          <Input
            className={cx(styles.input)}
            placeholder={strings.goTo.placeholder}
            spellCheck={false}
          />
        </TextField>
        <ListBox
          aria-label={strings.goTo.listLabel}
          items={hits}
          className={cx(styles.list)}
          onAction={(id) => {
            if (!fresh) {
              setWaitingFor(query.trim());
              return;
            }
            const hit = fresh.find((h) => h.id === id);
            if (hit) onPick(hit);
          }}
        >
          {(hit) => <HitRow hit={hit} />}
        </ListBox>
      </Autocomplete>
      <Note search={search} />
      <div className={cx(styles.keys)} aria-hidden="true">
        <span>
          <Shortcut keys={shortcut('goToChoose').keys.flat()} /> {strings.goTo.choose}
        </span>
        <span>
          <Shortcut keys={keysOf('goToOpen')} /> {strings.goTo.open}
        </span>
        <span>
          <Shortcut keys={keysOf('goToClose')} /> {strings.goTo.close}
        </span>
      </div>
    </Dialog>
  );
}

/** Opens the box, from the shortcut. */
export interface GoToSymbolHandle {
  open(): void;
}

/**
 * Go to class or symbol (S2-05): a box over the code, like a command palette. The classes that
 * match come first, then the methods and fields; Enter opens the chosen one where it is declared.
 * Esc or a click outside closes it, and the focus goes back where it was. Mounted with the open
 * project (keyed by it): whether it is open goes with the project, so reopening the APK finds it
 * closed.
 */
export function GoToSymbol({
  ref,
  onPick,
  onGiveBack,
}: {
  readonly ref?: Ref<GoToSymbolHandle>;
  readonly onPick: (hit: SymbolHit) => void;
  /** Puts the focus back where it was (useAreaKeys). */
  readonly onGiveBack: (el: HTMLElement | null) => void;
}) {
  const [isOpen, setOpen] = useState(false);
  // Where the focus was when it opened: closed without a pick, the focus goes back there.
  const from = useRef<HTMLElement | null>(null);
  useImperativeHandle(
    ref,
    () => ({
      open: () => {
        if (!isOpen) from.current = deepActiveElement();
        setOpen(true);
      },
    }),
    [isOpen],
  );
  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (open) return;
        setOpen(false);
        onGiveBack(from.current);
        from.current = null;
      }}
      isDismissable
      className={cx(styles.overlay)}
    >
      <Modal className={cx(styles.modal)}>
        <GoToBox
          onPick={(hit) => {
            setOpen(false);
            from.current = null;
            onPick(hit);
          }}
        />
      </Modal>
    </ModalOverlay>
  );
}
