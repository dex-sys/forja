import {
  Tab as AriaTab,
  TabList as AriaTabList,
  TabPanel as AriaTabPanel,
  Tabs as AriaTabs,
  type TabListProps as AriaTabListProps,
  type TabPanelProps as AriaTabPanelProps,
  type TabProps as AriaTabProps,
  type TabsProps as AriaTabsProps,
} from 'react-aria-components';
import { cx } from './cx';
import styles from './Tabs.module.css';

export function Tabs(props: Omit<AriaTabsProps, 'className' | 'style'>) {
  return <AriaTabs {...props} className={cx(styles.tabs)} />;
}

export function TabList<T extends object>(props: Omit<AriaTabListProps<T>, 'className' | 'style'>) {
  return <AriaTabList {...props} className={cx(styles.list)} />;
}

export interface TabProps extends Omit<AriaTabProps, 'className' | 'style'> {
  /** A preview tab (italic label) is replaced by the next single click (design system §7). */
  readonly isPreview?: boolean;
}

export function Tab({ isPreview = false, ...props }: TabProps) {
  return <AriaTab {...props} data-preview={isPreview || undefined} className={cx(styles.tab)} />;
}

export function TabPanel(props: Omit<AriaTabPanelProps, 'className' | 'style'>) {
  return <AriaTabPanel {...props} className={cx(styles.panel)} />;
}

/** Class names, for the specimen page. */
export const tabsClass = { list: cx(styles.list), tab: cx(styles.tab) };
