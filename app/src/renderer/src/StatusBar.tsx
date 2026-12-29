import type { ReactNode } from 'react';
import { Keyboard, Lock } from 'lucide-react';
import type { EngineView } from './engine/engine-view';
import { keysOf } from './shortcuts/shortcuts';
import { strings } from './strings';
import {
  StatusAction,
  StatusBar as Bar,
  StatusButton,
  StatusDot,
  StatusItem,
  StatusSpacer,
  StatusText,
} from './ui/StatusBar';

export interface StatusBarProps {
  readonly engine: EngineView;
  /** jadx version of the open project, once there is one. */
  readonly jadxVersion?: string | undefined;
  /** What going through the bookmarks says (S3-04): `Bookmark 3 of 12`. */
  readonly said?: ReactNode;
  /** What the Frida session is in (S5-06). */
  readonly frida?: ReactNode;
  /** Opens the shortcuts sheet (S2-12). */
  readonly onShortcuts: () => void;
  /** Why the project is not saved (S3-02); nothing while all is well. */
  readonly unsaved?: string | undefined;
  readonly onRetrySave: () => void;
}

export function StatusBar({
  engine,
  jadxVersion,
  said,
  frida,
  onShortcuts,
  unsaved,
  onRetrySave,
}: StatusBarProps) {
  return (
    <Bar>
      <StatusItem role="status">
        <StatusDot tone={engine.tone} />
        {engine.label}
      </StatusItem>
      {jadxVersion && <StatusItem>jadx {jadxVersion}</StatusItem>}
      {unsaved !== undefined && (
        <>
          <StatusItem role="status" long>
            <StatusDot tone="danger" />
            <StatusText>{strings.shell.notSaved(unsaved)}</StatusText>
          </StatusItem>
          <StatusAction onPress={onRetrySave}>{strings.shell.retrySave}</StatusAction>
        </>
      )}
      {/* Always there: a region that appears with its text is not announced. */}
      <StatusItem role="status" long>
        <StatusText>{said}</StatusText>
      </StatusItem>
      <StatusSpacer />
      {frida}
      <StatusItem>
        <Lock size={12} strokeWidth={1.8} aria-hidden="true" />
        {strings.shell.localOnly}
      </StatusItem>
      <StatusButton
        label={strings.shortcuts.title}
        shortcut={keysOf('shortcuts')}
        area="status"
        onPress={onShortcuts}
      >
        <Keyboard size={14} strokeWidth={1.6} aria-hidden="true" />
      </StatusButton>
    </Bar>
  );
}
