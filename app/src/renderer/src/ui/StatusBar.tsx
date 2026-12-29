import type { ReactNode } from 'react';
import { Button } from 'react-aria-components';
import { cx } from './cx';
import { Shortcut } from './Kbd';
import styles from './StatusBar.module.css';
import { Tooltip, TooltipTrigger } from './Tooltip';

export function StatusBar({ children }: { readonly children: ReactNode }) {
  return <footer className={styles.bar}>{children}</footer>;
}

export interface StatusItemProps {
  readonly children: ReactNode;
  /** `status` for an item whose changes should be announced. */
  readonly role?: 'status' | undefined;
  /** Its text can be of any length: it gives way to the others, and is cut (StatusText). */
  readonly long?: boolean;
}

export function StatusItem({ children, role, long = false }: StatusItemProps) {
  return (
    <span className={cx(styles.item, long && styles.long)} role={role}>
      {children}
    </span>
  );
}

/** The text of a `long` item: with the pointer over it, whole if it is cut. */
export function StatusText({ children }: { readonly children: ReactNode }) {
  return (
    <span
      className={cx(styles.text)}
      onMouseEnter={({ currentTarget: text }) => {
        const cut = text.scrollWidth > text.clientWidth;
        text.title = cut ? text.textContent : '';
      }}
    >
      {children}
    </span>
  );
}

/** An icon-only action as tall as the bar, with its name and keys in a tooltip. */
export function StatusButton({
  label,
  shortcut,
  area,
  onPress,
  children,
}: {
  readonly label: string;
  readonly shortcut: readonly string[];
  /** The area F6 finds it by (S2-12). */
  readonly area: string;
  readonly onPress: () => void;
  readonly children: ReactNode;
}) {
  return (
    <TooltipTrigger>
      <Button
        aria-label={label}
        className={cx(styles.button)}
        data-area={area}
        onPress={onPress}
      >
        {children}
      </Button>
      <Tooltip placement="top end">
        {label}
        <Shortcut keys={shortcut} />
      </Tooltip>
    </TooltipTrigger>
  );
}

/** An action in words, beside what it is about. */
export function StatusAction({
  onPress,
  children,
}: {
  readonly onPress: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Button className={cx(styles.button, styles.action)} onPress={onPress}>
      {children}
    </Button>
  );
}

/** Pushes the items after it to the right. */
export function StatusSpacer() {
  return <span className={styles.spacer} />;
}

export type StatusTone = 'idle' | 'busy' | 'ok' | 'danger';

/** Coloured dot. Decorative: the item next to it always says the same in words. */
export function StatusDot({ tone }: { readonly tone: StatusTone }) {
  return <span className={cx(styles.dot, styles[tone])} aria-hidden="true" />;
}
