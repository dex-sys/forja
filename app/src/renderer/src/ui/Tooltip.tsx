import type { ReactNode } from 'react';
import {
  Tooltip as AriaTooltip,
  TooltipTrigger as AriaTooltipTrigger,
  type TooltipProps as AriaTooltipProps,
  type TooltipTriggerComponentProps,
} from 'react-aria-components';
import { cx } from './cx';
import styles from './Tooltip.module.css';

/** Delay before a tooltip shows on hover; keyboard focus shows it at once (React Aria). */
export const TOOLTIP_DELAY_MS = 600;

export function TooltipTrigger(props: TooltipTriggerComponentProps) {
  return <AriaTooltipTrigger delay={TOOLTIP_DELAY_MS} closeDelay={0} {...props} />;
}

export interface TooltipProps extends Omit<AriaTooltipProps, 'className' | 'style' | 'children'> {
  readonly children: ReactNode;
}

export function Tooltip({ children, ...props }: TooltipProps) {
  return (
    <AriaTooltip offset={6} {...props} className={cx(styles.tooltip)}>
      {children}
    </AriaTooltip>
  );
}

/** Class name of the bubble, for the specimen page. */
export const tooltipClass = cx(styles.tooltip);
