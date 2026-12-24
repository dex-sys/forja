import { Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ProjectState } from '@shared/project';
import { OpenPhase, type OpenPhaseCode } from '@shared/protocol';
import { formatElapsed } from '../format';
import { overlayOpen } from '../shortcuts/overlay';
import { keysOf, matches } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import { Shortcut } from '../ui/Kbd';
import { Mark } from '../ui/Mark';
import styles from './Opening.module.css';

const PHASES: readonly OpenPhaseCode[] = [OpenPhase.reading, OpenPhase.loading, OpenPhase.indexing];

type Opening = Extract<ProjectState, { kind: 'opening' }>;

/** Seconds since `since`, ticking once a second (text only: nothing here animates, §2.5). */
export function useElapsed(since: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  return now - since;
}

/**
 * While a file opens: which phase the engine is in, how long it has taken, and a way out (the
 * button or Esc). jadx reports phases, not percentages, so there is no progress bar to fake.
 */
export function Opening({ state }: { readonly state: Opening }) {
  const elapsed = useElapsed(state.startedAt);
  const current = state.phase ? PHASES.indexOf(state.phase) : -1;

  useEffect(() => {
    if (state.cancelling) return;
    const onKey = (e: KeyboardEvent) => {
      // The shortcuts sheet closes with Esc too.
      if (matches(e, 'cancelOpen') && !overlayOpen()) {
        e.preventDefault();
        void window.forja.project.cancelOpen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [state.cancelling]);

  const note = state.cancelling
    ? strings.opening.cancelling
    : state.phase === null
      ? strings.opening.startingEngine
      : strings.opening.elapsed(formatElapsed(elapsed));

  return (
    <div className={styles.opening} data-area="main">
      <div className={styles.panel}>
        <Mark large />
        <h1 className={styles.title}>
          {strings.opening.title} <span className={cx('ident', styles.name)}>{state.name}</span>
        </h1>
        <ol className={styles.steps}>
          {PHASES.map((phase, i) => {
            const step = i < current ? 'done' : i === current ? 'current' : 'pending';
            return (
              <li key={phase} className={cx(styles.step, styles[step])}>
                <span className={styles.marker} aria-hidden="true">
                  {step === 'done' && <Check size={12} strokeWidth={2} />}
                </span>
                {strings.opening.phases[phase]}
                <span className="visually-hidden">
                  {step === 'done'
                    ? strings.opening.done
                    : step === 'current'
                      ? strings.opening.current
                      : strings.opening.pending}
                </span>
              </li>
            );
          })}
        </ol>
        {/* Phase changes are announced; the ticking seconds are not. */}
        <p className="visually-hidden" aria-live="polite">
          {state.cancelling
            ? strings.opening.cancelling
            : state.phase
              ? strings.opening.phases[state.phase]
              : strings.opening.startingEngine}
        </p>
        <p className={styles.note}>{note}</p>
        <Button
          autoFocus
          isDisabled={state.cancelling}
          onPress={() => {
            void window.forja.project.cancelOpen();
          }}
        >
          {strings.opening.cancel}
          <Shortcut keys={keysOf('cancelOpen')} />
        </Button>
      </div>
    </div>
  );
}
