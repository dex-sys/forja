import { useRef } from 'react';
import { Keyboard, Menu, MenuItem, Popover, Separator, Text } from 'react-aria-components';
import { keysText } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { cx } from '../ui/cx';
import styles from './CodeMenu.module.css';

export interface CodeMenuState {
  /** Where to open, relative to the code view. */
  readonly x: number;
  readonly y: number;
  readonly canGoToDefinition: boolean;
  readonly canFindUsages: boolean;
  readonly canTrace: boolean;
  readonly canShowFlow: boolean;
  readonly canShowCalls: boolean;
  readonly canShowCallGraph: boolean;
  readonly canCopyFridaHook: boolean;
  readonly canCopy: boolean;
  readonly canRename: boolean;
  /** A note can be written there; `edit` when one is drawn on that line. */
  readonly note: 'add' | 'edit' | null;
  /** A bookmark can be put there; `remove` when one is drawn on that line. */
  readonly bookmark: 'add' | 'remove' | null;
}

interface CodeMenuProps {
  readonly menu: CodeMenuState;
  readonly onGoToDefinition: () => void;
  readonly onFindUsages: () => void;
  readonly onTrace: () => void;
  readonly onFlow: () => void;
  readonly onCalls: () => void;
  readonly onCallGraph: () => void;
  readonly onFridaHook: () => void;
  readonly onAddHook: () => void;
  readonly onCopy: () => void;
  readonly onNote: () => void;
  readonly onRename: () => void;
  readonly onBookmark: () => void;
  /** In a file of strings only (S2-11). */
  readonly onShowTable?: (() => void) | undefined;
  readonly onClose: () => void;
}

/**
 * The context menu of the code (S2-02, decision of the PO): it always opens, with the actions
 * that do not apply where it opened disabled but listed, so they are always where they were.
 * React Aria gives it the menu's keys, and the focus goes back to the code when it closes.
 */
export function CodeMenu({ menu, onGoToDefinition, onFindUsages, onTrace, onFlow, onCalls, onCallGraph, onFridaHook, onAddHook, onCopy, onNote, onRename, onBookmark, onShowTable, onClose }: CodeMenuProps) {
  // The point it opens at: an empty box there, for the popover to place itself against.
  const anchor = useRef<HTMLDivElement>(null);
  const noteLabel = menu.note === 'edit' ? strings.code.menu.editNote : strings.code.menu.addNote;
  const bookmarkLabel =
    menu.bookmark === 'remove' ? strings.code.menu.removeBookmark : strings.code.menu.addBookmark;
  const disabled = [
    ...(menu.note ? [] : ['note']),
    ...(menu.bookmark ? [] : ['bookmark']),
    ...(menu.canGoToDefinition ? [] : ['definition']),
    ...(menu.canFindUsages ? [] : ['usages']),
    ...(menu.canTrace ? [] : ['trace']),
    ...(menu.canShowFlow ? [] : ['flow']),
    ...(menu.canShowCalls ? [] : ['calls']),
    ...(menu.canShowCallGraph ? [] : ['callGraph']),
    ...(menu.canCopyFridaHook ? [] : ['fridaHook', 'addHook']),
    ...(menu.canRename ? [] : ['rename']),
    ...(menu.canCopy ? [] : ['copy']),
  ];
  return (
    <>
      <div ref={anchor} className={cx(styles.anchor)} style={{ left: menu.x, top: menu.y }} />
      <Popover
        triggerRef={anchor}
        isOpen
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        placement="bottom start"
        offset={2}
        className={cx(styles.popover)}
      >
        <Menu
          aria-label={strings.code.menu.label}
          autoFocus="first"
          disabledKeys={disabled}
          className={cx(styles.menu)}
          onAction={(key) => {
            if (key === 'definition') onGoToDefinition();
            else if (key === 'usages') onFindUsages();
            else if (key === 'trace') onTrace();
            else if (key === 'flow') onFlow();
            else if (key === 'calls') onCalls();
            else if (key === 'callGraph') onCallGraph();
            else if (key === 'fridaHook') onFridaHook();
            else if (key === 'addHook') onAddHook();
            else if (key === 'copy') onCopy();
            else if (key === 'note') onNote();
            else if (key === 'rename') onRename();
            else if (key === 'bookmark') onBookmark();
            else if (key === 'table') onShowTable?.();
          }}
        >
          <MenuItem id="definition" textValue={strings.code.menu.goToDefinition} className={cx(styles.item)}>
            <Text slot="label">{strings.code.menu.goToDefinition}</Text>
            <Keyboard className={cx(styles.keys)}>{keysText('definition')}</Keyboard>
          </MenuItem>
          <MenuItem id="usages" textValue={strings.code.menu.findUsages} className={cx(styles.item)}>
            <Text slot="label">{strings.code.menu.findUsages}</Text>
            <Keyboard className={cx(styles.keys)}>{keysText('usages')}</Keyboard>
          </MenuItem>
          <MenuItem id="trace" textValue={strings.code.menu.trace} className={cx(styles.item)}>
            <Text slot="label">{strings.code.menu.trace}</Text>
            <Keyboard className={cx(styles.keys)}>{keysText('trace')}</Keyboard>
          </MenuItem>
          <MenuItem id="flow" textValue={strings.code.menu.flow} className={cx(styles.item)}>
            <Text slot="label">{strings.code.menu.flow}</Text>
            <Keyboard className={cx(styles.keys)}>{keysText('flow')}</Keyboard>
          </MenuItem>
          <MenuItem id="calls" textValue={strings.code.menu.calls} className={cx(styles.item)}>
            <Text slot="label">{strings.code.menu.calls}</Text>
            <Keyboard className={cx(styles.keys)}>{keysText('calls')}</Keyboard>
          </MenuItem>
          <MenuItem id="callGraph" textValue={strings.code.menu.callGraph} className={cx(styles.item)}>
            <Text slot="label">{strings.code.menu.callGraph}</Text>
            <Keyboard className={cx(styles.keys)}>{keysText('callGraph')}</Keyboard>
          </MenuItem>
          {onShowTable && (
            <MenuItem id="table" textValue={strings.table.showAsTable} className={cx(styles.item)}>
              <Text slot="label">{strings.table.showAsTable}</Text>
            </MenuItem>
          )}
          <MenuItem id="rename" textValue={strings.code.menu.rename} className={cx(styles.item)}>
            <Text slot="label">{strings.code.menu.rename}</Text>
            <Keyboard className={cx(styles.keys)}>{keysText('rename')}</Keyboard>
          </MenuItem>
          <MenuItem id="note" textValue={noteLabel} className={cx(styles.item)}>
            <Text slot="label">{noteLabel}</Text>
            <Keyboard className={cx(styles.keys)}>{keysText('note')}</Keyboard>
          </MenuItem>
          <MenuItem id="bookmark" textValue={bookmarkLabel} className={cx(styles.item)}>
            <Text slot="label">{bookmarkLabel}</Text>
            <Keyboard className={cx(styles.keys)}>{keysText('bookmark')}</Keyboard>
          </MenuItem>
          <Separator className={cx(styles.separator)} />
          <MenuItem id="copy" textValue={strings.code.menu.copy} className={cx(styles.item)}>
            <Text slot="label">{strings.code.menu.copy}</Text>
            <Keyboard className={cx(styles.keys)}>{keysText('copy')}</Keyboard>
          </MenuItem>
          <MenuItem id="fridaHook" textValue={strings.code.menu.fridaHook} className={cx(styles.item)}>
            <Text slot="label">{strings.code.menu.fridaHook}</Text>
            <Keyboard className={cx(styles.keys)}>{keysText('fridaHook')}</Keyboard>
          </MenuItem>
          <MenuItem id="addHook" textValue={strings.code.menu.addHook} className={cx(styles.item)}>
            <Text slot="label">{strings.code.menu.addHook}</Text>
          </MenuItem>
        </Menu>
      </Popover>
    </>
  );
}
