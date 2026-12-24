import { Info, X } from 'lucide-react';
import type { ReactNative } from '@shared/protocol';
import { strings } from '../strings';
import { Button, IconButton } from '../ui/Button';
import { cx } from '../ui/cx';
import { OddName } from '../ui/OddName';
import styles from './FailureNotice.module.css';

/** The path of the bundle in the APK, from its node's id. */
export const bundlePath = (nodeId: string): string => nodeId.slice(nodeId.indexOf(':') + 1);

/** A React Native app's logic is not in its Java code (S3-14): where it is, and a way there. */
export function ReactNativeNotice({
  app,
  onOpen,
  onDismiss,
}: {
  readonly app: ReactNative;
  readonly onOpen: (bundle: string) => void;
  readonly onDismiss: () => void;
}) {
  const { bundle } = app;
  const text = strings.hermes.notice;
  return (
    <div className={cx(styles.notice, styles.info)} role="status">
      <Info className={cx(styles.icon)} size={16} strokeWidth={1.6} aria-hidden="true" />
      <div className={cx(styles.text)}>
        <p className={cx(styles.message)}>
          {bundle ? (
            <>
              {text.before}
              <span className="ident">
                <OddName text={bundlePath(bundle)} />
              </span>
              {text.after(
                app.kind === 'hermes'
                  ? text.hermes(app.version ?? null)
                  : app.kind === 'javascript'
                    ? text.javascript
                    : text.unknown,
              )}
            </>
          ) : (
            text.noBundle
          )}
        </p>
      </div>
      {bundle && (
        <Button
          onPress={() => {
            onOpen(bundle);
          }}
        >
          {text.open}
        </Button>
      )}
      <IconButton label={strings.failure.dismiss} variant="ghost" onPress={onDismiss}>
        <X size={14} strokeWidth={1.6} aria-hidden="true" />
      </IconButton>
    </div>
  );
}
