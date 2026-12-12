import type { EngineStatus } from '@shared/engine-status';
import { strings } from '../strings';

const s = strings.engine;

/** Tone of the status bar dot. */
export type EngineTone = 'idle' | 'busy' | 'ok' | 'danger';

export interface EngineAlert {
  readonly title: string;
  readonly detail: string;
  /** Restarting cannot fix a protocol mismatch, so it is not offered then. */
  readonly canRestart: boolean;
}

export interface EngineView {
  readonly tone: EngineTone;
  readonly label: string;
  readonly alert?: EngineAlert;
}

/** What the UI shows for each engine status. Pure, so it is unit tested. */
export function describeEngine(status: EngineStatus): EngineView {
  switch (status.state) {
    case 'stopped':
      return { tone: 'idle', label: s.stopped };
    case 'starting':
      return { tone: 'busy', label: s.starting };
    case 'ready':
      return {
        tone: 'ok',
        // "25.0.5.1+2-1-Debian" → "25.0.5.1": the build suffix is noise in the status bar.
        label: s.ready(status.engine.version, status.engine.javaVersion.split('+')[0] ?? ''),
      };
    case 'crashed':
      return {
        tone: 'danger',
        label: s.crashed,
        alert: {
          title: s.crashedTitle,
          detail:
            status.signal !== null
              ? s.killedBySignal(status.signal)
              : s.exitedWithCode(status.exitCode ?? -1),
          canRestart: true,
        },
      };
    case 'incompatible':
      return {
        tone: 'danger',
        label: s.incompatible,
        alert: { title: s.incompatibleTitle, detail: status.message, canRestart: false },
      };
    case 'unavailable':
      return {
        tone: 'danger',
        label: s.unavailable,
        alert: { title: s.unavailableTitle, detail: status.message, canRestart: true },
      };
  }
}
