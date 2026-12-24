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
} from './ui/StatusBar';

export interface StatusBarProps {
  readonly engine: EngineView;
  /** jadx version of the open project, once there is one. */
  readonly jadxVersion?: string | undefined;
  /** Opens the shortcuts sheet (S2-12). */
  readonly onShortcuts: () => void;
  /** Why the project is not saved (S3-02); nothing while all is well. */
  readonly unsaved?: string | undefined;
  readonly onRetrySave: () => void;
}

export function StatusBar({
  engine,
  jadxVersion,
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
          <StatusItem role="status">
            <StatusDot tone="danger" />
            {strings.shell.notSaved(unsaved)}
          </StatusItem>
          <StatusAction onPress={onRetrySave}>{strings.shell.retrySave}</StatusAction>
        </>
      )}
      <StatusSpacer />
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
