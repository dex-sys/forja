// "Add Frida hook to script…" (S5-05): to a new script, or to one of the project's.
import { useState } from 'react';
import {
  Dialog,
  Heading,
  ListBox,
  ListBoxItem,
  Modal,
  ModalOverlay,
} from 'react-aria-components';
import { strings } from '../strings';
import { cx } from '../ui/cx';
import { deepActiveElement } from '../ui/focus';
import { OddName } from '../ui/OddName';
import styles from './Scripts.module.css';

const s = strings.scripts.choose;
const NEW = 'new';

interface HookDialogProps {
  /** The method. */
  readonly name: string;
  readonly scripts: readonly { readonly id: string; readonly file: string }[];
  /** Null: a new one. */
  readonly onChoose: (id: string | null) => void;
  /** Closed without choosing: with what had the focus before. */
  readonly onClose: (from: HTMLElement | null) => void;
}

export function HookDialog({ name, scripts, onChoose, onClose }: HookDialogProps) {
  const [from] = useState(() => deepActiveElement());
  const rows = [{ id: NEW, file: null }, ...scripts.map(({ id, file }) => ({ id: `s:${id}`, file }))];
  return (
    <ModalOverlay
      isOpen
      isDismissable
      onOpenChange={(open) => {
        if (!open) onClose(from);
      }}
      className={cx(styles.overlay)}
    >
      <Modal className={cx(styles.modal)}>
        <Dialog className={cx(styles.dialog)}>
          <Heading slot="title" className={cx(styles.dialogTitle)}>
            <OddName text={s.title(name)} />
          </Heading>
          <ListBox
            aria-label={s.list}
            autoFocus="first"
            items={rows}
            className={cx(styles.choices)}
            onAction={(key) => {
              onChoose(key === NEW ? null : String(key).slice('s:'.length));
            }}
          >
            {({ file }) => (
              <ListBoxItem textValue={file ?? s.new} className={cx(styles.row)}>
                {file === null ? s.new : <span className={cx(styles.file)}><OddName text={file} /></span>}
              </ListBoxItem>
            )}
          </ListBox>
          <p className={cx(styles.dialogHint)}>{s.hint}</p>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
