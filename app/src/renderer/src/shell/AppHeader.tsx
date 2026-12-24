import type { ReactNode } from 'react';
import { strings } from '../strings';
import { cx } from '../ui/cx';
import { Mark } from '../ui/Mark';
import { OddName } from '../ui/OddName';
import styles from './AppHeader.module.css';

export interface AppHeaderProps {
  /** The open file: its name (data from the binary, in the code font) and a detail. */
  readonly file?:
    | {
        readonly name: string;
        readonly meta: ReactNode;
        /** The project file's name, when the user saved one (S3-02). */
        readonly project?: string | null;
      }
    | undefined;
  /** The menu bar (S2-23). */
  readonly menu: ReactNode;
}

/** Top bar: the brand, the menus and, with a project open, which file it is. */
export function AppHeader({ file, menu }: AppHeaderProps) {
  return (
    <header className={styles.header}>
      <div className={styles.brand}>
        <Mark />
        {strings.appName}
      </div>
      {menu}
      {file && (
        <div className={styles.file}>
          <span className={cx('ident', styles.fileName)}>{file.name}</span>
          <span className={styles.fileMeta}>{file.meta}</span>
          {file.project != null && (
            <span className={cx('ident', styles.fileName, styles.project)}>
              <OddName text={file.project} />
            </span>
          )}
        </div>
      )}
    </header>
  );
}
