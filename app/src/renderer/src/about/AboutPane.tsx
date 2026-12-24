import { useEffect, useState } from 'react';
import type { AboutInfo } from '@shared/about';
import { useEngineStatus } from '../engine/useEngineStatus';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import styles from './AboutDialog.module.css';
import { detailRows, detailsText } from './about-details';

/**
 * The session denies the Clipboard API (S1-07): the browser's copy command, answered with our
 * own text.
 */
function copyText(text: string): void {
  const onCopy = (e: ClipboardEvent) => {
    e.clipboardData?.setData('text/plain', text);
    e.preventDefault();
  };
  document.addEventListener('copy', onCopy, { once: true });
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- see above
  document.execCommand('copy');
  document.removeEventListener('copy', onCopy);
}

export function AboutPane() {
  const [info, setInfo] = useState<AboutInfo | null>(null);
  const [copied, setCopied] = useState(false);
  // The engine may start, or stop, with the dialog open.
  const { state } = useEngineStatus();
  useEffect(() => {
    let live = true;
    void window.forja.about.info().then((i) => {
      if (live) setInfo(i);
    });
    return () => {
      live = false;
    };
  }, [state]);
  const s = strings.about;
  return (
    // It may not fit in a short window: it scrolls, with the keyboard too.
    <div className={cx(styles.about)} tabIndex={0} role="region" aria-label={s.about}>
      {info && (
        <>
          <p className={cx(styles.name)}>{s.name(info.forja)}</p>
          <p>{s.what}</p>
          <p>{s.jadx(info.jadx)}</p>
          <p>{s.local}</p>
          <h3 className={cx(styles.subhead)}>{s.versions}</h3>
          <dl className={cx(styles.versions)}>
            {/* Forja's own is the heading above: it is here for the copy. */}
            {detailRows(info)
              .slice(1)
              .map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
          </dl>
          <div className={cx(styles.actions)}>
            <Button
              onPress={() => {
                copyText(detailsText(info));
                setCopied(true);
              }}
            >
              {s.copy}
            </Button>
            <span role="status" className={cx(styles.copied)}>
              {copied ? s.copied : ''}
            </span>
          </div>
          <p className={cx(styles.address)}>
            {s.address}: <span className={cx('ident', styles.selectable)}>{s.url}</span>
          </p>
        </>
      )}
    </div>
  );
}
