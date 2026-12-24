import { CircleAlert, FileArchive, FolderOpen, X } from 'lucide-react';
import { useState } from 'react';
import { Button as AriaButton, GridList, GridListItem } from 'react-aria-components';
import type { OpenFailure, RecentFile } from '@shared/project';
import { formatBytes, formatCount, formatWhen } from '../format';
import { FailureNotice } from '../project/FailureNotice';
import { keysOf } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { IconButton } from '../ui/Button';
import { cx } from '../ui/cx';
import { Shortcut } from '../ui/Kbd';
import { Mark } from '../ui/Mark';
import styles from './Welcome.module.css';

export interface WelcomeProps {
  readonly recents: readonly RecentFile[] | null;
  readonly failure?: OpenFailure | undefined;
}

/** The screen with nothing open (RF-06): open a file, or pick up a recent one. */
export function Welcome({ recents, failure }: WelcomeProps) {
  // Read once: the relative dates do not need to tick while the screen is shown.
  const [now] = useState(() => Date.now());
  return (
    <div className={styles.welcome} data-area="main">
      <section className={styles.intro} aria-labelledby="welcome-title">
        <Mark large />
        <h1 id="welcome-title" className={styles.title}>
          {strings.appName}
        </h1>
        <p className={styles.tagline}>{strings.welcome.tagline}</p>
        <AriaButton
          className={cx(styles.open)}
          autoFocus
          onPress={() => {
            void window.forja.project.openDialog();
          }}
        >
          <FolderOpen size={16} strokeWidth={1.6} aria-hidden="true" />
          <span className={styles.openLabel}>{strings.welcome.open}</span>
          <Shortcut keys={keysOf('open')} />
        </AriaButton>
        <p className={styles.dropHint}>{strings.welcome.dropHint}</p>
        {failure && (
          <div className={styles.failure}>
            <FailureNotice failure={failure} />
          </div>
        )}
      </section>

      <section className={styles.recent} aria-labelledby="recent-title">
        <h2 id="recent-title" className={styles.recentTitle}>
          {strings.welcome.recent}
        </h2>
        {recents && (
          <GridList
            aria-labelledby="recent-title"
            className={cx(styles.list)}
            items={recents}
            onAction={(path) => {
              void window.forja.project.openRecent(String(path));
            }}
            renderEmptyState={() => <p className={styles.empty}>{strings.welcome.noRecent}</p>}
          >
            {(file) => <RecentRow file={file} now={now} />}
          </GridList>
        )}
      </section>
    </div>
  );
}

function RecentRow({ file, now }: { readonly file: RecentFile; readonly now: number }) {
  return (
    <GridListItem
      id={file.path}
      textValue={file.name}
      className={cx(styles.row, file.missing && styles.missing)}
    >
      <FileArchive className={styles.rowIcon} size={16} strokeWidth={1.6} aria-hidden="true" />
      <span className={cx('ident', styles.name)}>{file.name}</span>
      <span className={styles.when}>{formatWhen(file.openedAt, now)}</span>
      <span className={styles.meta}>
        {file.missing ? (
          <span className={styles.missingNote}>
            <CircleAlert size={12} strokeWidth={1.8} aria-hidden="true" />
            {strings.welcome.missing}
          </span>
        ) : (
          <span>{strings.welcome.classes(file.classCount, formatCount(file.classCount))}</span>
        )}
        <span className={styles.folder}>{file.folder}</span>
      </span>
      <span className={styles.size}>{formatBytes(file.sizeBytes)}</span>
      <span className={styles.remove}>
        <IconButton
          label={strings.welcome.remove(file.name)}
          onPress={() => {
            void window.forja.recents.remove(file.path);
          }}
        >
          <X size={14} strokeWidth={1.6} aria-hidden="true" />
        </IconButton>
      </span>
    </GridListItem>
  );
}
