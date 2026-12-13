import { Lock } from 'lucide-react';
import type { EngineView } from './engine/engine-view';
import { strings } from './strings';
import { StatusBar as Bar, StatusDot, StatusItem, StatusSpacer } from './ui/StatusBar';

export interface StatusBarProps {
  readonly engine: EngineView;
  /** jadx version of the open project, once there is one. */
  readonly jadxVersion?: string | undefined;
}

export function StatusBar({ engine, jadxVersion }: StatusBarProps) {
  return (
    <Bar>
      <StatusItem role="status">
        <StatusDot tone={engine.tone} />
        {engine.label}
      </StatusItem>
      {jadxVersion && <StatusItem>jadx {jadxVersion}</StatusItem>}
      <StatusSpacer />
      <StatusItem>
        <Lock size={12} strokeWidth={1.8} aria-hidden="true" />
        {strings.shell.localOnly}
      </StatusItem>
    </Bar>
  );
}
