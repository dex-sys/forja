import { useEffect, useState, type ReactNode } from 'react';
import { strings } from '../strings';
import { PanelSplitter } from '../ui/PanelSplitter';
import { loadLayout, saveLayout, SIDEBAR, type Layout } from './layout';
import styles from './Shell.module.css';

const SIDEBAR_ID = 'forja-sidebar';
/** Writes are grouped while the splitter is dragged. */
const SAVE_DELAY_MS = 250;

export interface ShellProps {
  /** Shown above everything, such as the engine alert. */
  readonly banner?: ReactNode;
  readonly sidebar: ReactNode;
  readonly children: ReactNode;
  readonly statusBar: ReactNode;
}

/**
 * The window: sidebar, a splitter (mouse and keyboard), the main area and the status bar. The
 * sidebar width is remembered between sessions.
 */
export function Shell({ banner, sidebar, children, statusBar }: ShellProps) {
  const [layout, setLayout] = useState<Layout>(() => loadLayout(window.localStorage));

  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveLayout(window.localStorage, layout);
    }, SAVE_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [layout]);

  return (
    <div className={styles.shell}>
      <div>{banner}</div>
      <div className={styles.body}>
        <aside
          id={SIDEBAR_ID}
          className={styles.sidebar}
          style={{ width: layout.sidebar }}
          aria-label={strings.shell.sidebar}
        >
          {sidebar}
        </aside>
        <PanelSplitter
          orientation="vertical"
          size={layout.sidebar}
          min={SIDEBAR.min}
          max={SIDEBAR.max}
          defaultSize={SIDEBAR.initial}
          onSizeChange={(width) => {
            setLayout({ sidebar: width });
          }}
          label={strings.shell.resizeSidebar}
          controls={SIDEBAR_ID}
        />
        <main className={styles.main}>{children}</main>
      </div>
      {statusBar}
    </div>
  );
}
