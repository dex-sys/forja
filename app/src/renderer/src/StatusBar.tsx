import type { EngineView } from './engine/engine-view';
import { StatusBar as Bar, StatusDot, StatusItem, StatusSpacer } from './ui/StatusBar';

export function StatusBar({ engine }: { readonly engine: EngineView }) {
  return (
    <Bar>
      <StatusSpacer />
      <StatusItem role="status">
        <StatusDot tone={engine.tone} />
        {engine.label}
      </StatusItem>
    </Bar>
  );
}
