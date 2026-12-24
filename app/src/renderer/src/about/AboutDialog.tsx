import { X } from 'lucide-react';
import { useImperativeHandle, useRef, useState, type Ref } from 'react';
import { Button as AriaButton, Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';
import { overlayOpen } from '../shortcuts/overlay';
import { strings } from '../strings';
import { cx, iconProps } from '../ui/cx';
import { deepActiveElement } from '../ui/focus';
import { Tab, TabList, TabPanel, Tabs } from '../ui/Tabs';
import styles from './AboutDialog.module.css';
import { AboutPane } from './AboutPane';
import { LicencesPane } from './LicencesPane';

/**
 * The keyboard starts on the panes' tabs, where the arrows change pane: focused as soon as it is
 * in the page, which is after the dialog's first render.
 */
function focusTab(label: HTMLElement | null): void {
  label?.closest<HTMLElement>('[role=tab]')?.focus();
}

export interface AboutDialogHandle {
  open(): void;
}

/**
 * "About Forja" (S3-10, RF-52): from the Help menu. Esc, a press outside or the × close it, and
 * the focus goes back where it was, as with the shortcuts sheet.
 */
export function AboutDialog({
  onGiveBack,
  ref,
}: {
  /** Puts the focus back where it was (useAreaKeys). Stable. */
  readonly onGiveBack: (el: HTMLElement | null) => void;
  readonly ref?: Ref<AboutDialogHandle>;
}) {
  const [isOpen, setOpen] = useState(false);
  const from = useRef<HTMLElement | null>(null);
  useImperativeHandle(
    ref,
    () => ({
      open: () => {
        if (overlayOpen()) return;
        from.current = deepActiveElement();
        setOpen(true);
      },
    }),
    [],
  );
  const close = () => {
    setOpen(false);
    onGiveBack(from.current);
    from.current = null;
  };
  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      isDismissable
      className={cx(styles.overlay)}
    >
      <Modal className={cx(styles.modal)}>
        <Dialog className={cx(styles.dialog)}>
          <header className={cx(styles.head)}>
            <Heading slot="title" className={cx(styles.title)}>
              {strings.about.title}
            </Heading>
            <AriaButton className={cx(styles.close)} aria-label={strings.about.close} onPress={close}>
              <X {...iconProps} size={14} />
            </AriaButton>
          </header>
          <Tabs>
            <TabList aria-label={strings.about.panes}>
              <Tab id="about">
                <span ref={focusTab}>{strings.about.about}</span>
              </Tab>
              <Tab id="licences">{strings.about.licences}</Tab>
            </TabList>
            <TabPanel id="about">
              <AboutPane />
            </TabPanel>
            <TabPanel id="licences">
              <LicencesPane />
            </TabPanel>
          </Tabs>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
