import { Search } from 'lucide-react';
import { useState } from 'react';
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
import { strings } from '../strings';
import { cx, iconProps } from '../ui/cx';
import { Shortcut } from '../ui/Kbd';
import { KindGlyph } from '../ui/KindGlyph';
import styles from './GoToSymbol.module.css';
import { pieces, useSymbolSearch } from './symbol-search';

/** The letters of a name, the ones the query matched in `mark`. */
function Marked({ text, marks }: { readonly text: string; readonly marks: readonly number[] }) {
  return (
    <>
      {pieces(text, marks).map((piece, i) =>
        piece.marked ? (
          <mark key={i} className={cx(styles.match)}>
            {piece.text}
          </mark>
        ) : (
          piece.text
        ),
      )}
    </>
  );
}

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
        <Marked text={hit.name} marks={hit.byOriginal ? [] : hit.marks} />
        {hit.detail && <span className={cx(styles.detail)}>{hit.detail}</span>}
      </span>
      {hit.original != null && (
        <span className={cx(styles.original)}>
          {strings.goTo.inApk}{' '}
          <span className={cx(styles.originalName)}>
            <Marked text={hit.original} marks={hit.byOriginal ? hit.marks : []} />
          </span>
        </span>
      )}
      <span className={cx(styles.owner)}>{owner}</span>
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
            const hit = hits.find((h) => h.id === id);
            if (hit) onPick(hit);
          }}
        >
          {(hit) => <HitRow hit={hit} />}
        </ListBox>
      </Autocomplete>
      <Note search={search} />
      <div className={cx(styles.keys)} aria-hidden="true">
        <span>
          <Shortcut keys={['↑', '↓']} /> {strings.goTo.choose}
        </span>
        <span>
          <Shortcut keys={['Enter']} /> {strings.goTo.open}
        </span>
        <span>
          <Shortcut keys={['Esc']} /> {strings.goTo.close}
        </span>
      </div>
    </Dialog>
  );
}

/**
 * Go to class or symbol (S2-05): a box over the code, like a command palette. The classes that
 * match come first, then the methods and fields; Enter opens the chosen one where it is declared.
 * Esc or a click outside closes it, and the focus goes back where it was.
 */
export function GoToSymbol({
  isOpen,
  onClose,
  onPick,
}: {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly onPick: (hit: SymbolHit) => void;
}) {
  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      isDismissable
      className={cx(styles.overlay)}
    >
      <Modal className={cx(styles.modal)}>
        <GoToBox onPick={onPick} />
      </Modal>
    </ModalOverlay>
  );
}
