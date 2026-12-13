import type { ReactNode } from 'react';
import { Button as AriaButton, type ButtonProps as AriaButtonProps } from 'react-aria-components';
import styles from './Button.module.css';
import { cx } from './cx';
import { Shortcut } from './Kbd';
import { Tooltip, TooltipTrigger } from './Tooltip';

export type ButtonVariant = 'default' | 'primary' | 'ghost';

/** Class names of a button; exported so the specimen page can freeze its states. */
export function buttonClass(variant: ButtonVariant, iconOnly = false): string {
  return cx(styles.button, variant !== 'default' && styles[variant], iconOnly && styles.icon);
}

export interface ButtonProps extends Omit<AriaButtonProps, 'className' | 'style'> {
  /** `primary` marks the single main action of a screen (design system §1, principle 3). */
  readonly variant?: ButtonVariant;
}

export function Button({ variant = 'default', ...props }: ButtonProps) {
  return <AriaButton {...props} className={buttonClass(variant)} />;
}

export interface IconButtonProps
  extends Omit<AriaButtonProps, 'className' | 'style' | 'children' | 'aria-label'> {
  /** Accessible name, also shown in the tooltip. */
  readonly label: string;
  /** Keys of the shortcut that does the same, shown in the tooltip: `['Ctrl', 'O']`. */
  readonly shortcut?: readonly string[] | undefined;
  readonly variant?: Exclude<ButtonVariant, 'primary'>;
  /** The icon: a Lucide component with `iconProps`. */
  readonly children: ReactNode;
}

/** Square button with only an icon. It always has a name and a tooltip that shows it. */
export function IconButton({
  label,
  shortcut,
  variant = 'ghost',
  children,
  ...props
}: IconButtonProps) {
  return (
    <TooltipTrigger>
      <AriaButton {...props} aria-label={label} className={buttonClass(variant, true)}>
        {children}
      </AriaButton>
      <Tooltip>
        {label}
        {shortcut && <Shortcut keys={shortcut} />}
      </Tooltip>
    </TooltipTrigger>
  );
}
