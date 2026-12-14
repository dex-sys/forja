import { useEffect, useRef, useState, type ReactNode } from 'react';
import { strings } from '../strings';
import { PanelSplitter } from '../ui/PanelSplitter';
import { loadLayout, saveLayout, SIDEBAR, sidebarMax, type Layout } from './layout';
import styles from './Shell.module.css';

const SIDEBAR_ID = 'forja-sidebar';
/** Writes are grouped while the splitter is dragged. */
const SAVE_DELAY_MS = 250;

export interface ShellProps {
  readonly header: ReactNode;
  /** Shown under the header, such as the engine alert. */
  readonly banner?: ReactNode;
  /** Without a sidebar (nothing open) the main area takes the whole width. */
  readonly sidebar?: ReactNode;
  readonly children: ReactNode;
  readonly statusBar: ReactNode;
}

/**
 * The window: header, sidebar, a splitter (mouse and keyboard), the main area and the status
 * bar. The sidebar width is remembered between sessions.
 */
export function Shell({ header, banner, sidebar, children, statusBar }: ShellProps) {
  const [layout, setLayout] = useState<Layout>(() => loadLayout(window.localStorage));
  // The saved width is a preference: a narrow or zoomed window shows less of it without
  // forgetting it.
  const maxSidebar = sidebarMax(useViewportWidth());
  const sidebarWidth = Math.min(layout.sidebar, maxSidebar);

  // Saved only once the user moves the splitter: a default that was never chosen is not a
  // preference, and saving it would pin it if the default changes (S1-13).
  const chosen = useRef(false);
  useEffect(() => {
    if (!chosen.current) return;
    const timer = window.setTimeout(() => {
      saveLayout(window.localStorage, layout);
    }, SAVE_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [layout]);

  return (
    <div className={styles.shell}>
      {header}
      <div>{banner}</div>
      <div className={styles.body}>
        {sidebar !== undefined && (
          <>
        <aside
          id={SIDEBAR_ID}
          className={styles.sidebar}
          style={{ width: sidebarWidth }}
          aria-label={strings.shell.sidebar}
        >
          {sidebar}
        </aside>
        <PanelSplitter
          orientation="vertical"
          size={sidebarWidth}
          min={SIDEBAR.min}
          max={maxSidebar}
          defaultSize={SIDEBAR.initial}
          onSizeChange={(width) => {
            chosen.current = true;
            setLayout({ sidebar: width });
          }}
          label={strings.shell.resizeSidebar}
          controls={SIDEBAR_ID}
        />
          </>
        )}
        <main className={styles.main}>{children}</main>
      </div>
      {statusBar}
    </div>
  );
}

/** Width of the viewport in CSS px; zooming changes it too. */
function useViewportWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const update = () => {
      setWidth(window.innerWidth);
    };
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('resize', update);
    };
  }, []);
  return width;
}
