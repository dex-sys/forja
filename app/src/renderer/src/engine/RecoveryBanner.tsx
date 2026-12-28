// The open project without its engine (S3-11): what happened, "Restart engine" and, while the
// APK is opened again, how far it is. The project stays on screen under it.
import { TriangleAlert } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import type { EngineStop, ProjectState } from '@shared/project';
import { formatElapsed } from '../format';
import { useElapsed } from '../project/Opening';
import { areaOf } from '../shortcuts/useAreaKeys';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { iconProps } from '../ui/cx';
import { deepActiveElement, focusBack } from '../ui/focus';
import { NamedIn } from '../ui/OddName';
import styles from './EngineBanner.module.css';

const s = strings.engine;
/** A crash loop is told from the third time on. */
const TOLD_FROM = 3;

type OpenState = Extract<ProjectState, { kind: 'open' }>;

/** Whether the user works there: the menu, the status bar and this banner only pass through. */
function isPlace(el: Element | null): el is HTMLElement {
  const area = areaOf(el)?.dataset.area;
  return area !== undefined && area !== 'menu' && area !== 'status' && area !== 'banner';
}

/** The focus goes back to where it was once the banner, which may hold it, goes. */
function useFocusBack() {
  const banner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = banner.current;
    const at = deepActiveElement();
    let home = isPlace(at) ? at : null;
    const onFocus = (e: FocusEvent) => {
      const el = e.composedPath()[0];
      if (el instanceof HTMLElement && isPlace(el)) home = el;
    };
    document.addEventListener('focusin', onFocus, true);
    return () => {
      document.removeEventListener('focusin', onFocus, true);
      if (!node?.contains(document.activeElement)) return;
      const to = home?.isConnected
        ? home
        : document.querySelector<HTMLElement>('[role=tab][aria-selected=true]');
      if (to) focusBack(to);
    };
  }, []);
  return banner;
}

function Stopped({ name, stop }: { readonly name: string; readonly stop: EngineStop }) {
  const { exit, crashes, outOfMemoryMb, problem } = stop;
  return (
    <div className={styles.text} role="alert">
      <p className={styles.title}>{exit ? s.crashedTitle : s.stoppedTitle}</p>
      <p className={styles.detail}>
        {exit &&
          `${exit.signal !== null ? s.killedBySignal(exit.signal) : s.exitedWithCode(exit.exitCode ?? -1)} `}
        <NamedIn sentence={s.kept(name)} name={name} />
      </p>
      {crashes >= TOLD_FROM && <p className={styles.detail}>{s.repeated(crashes)}</p>}
      {outOfMemoryMb !== undefined && (
        <p className={styles.detail}>{s.outOfMemory(outOfMemoryMb)}</p>
      )}
      {problem !== undefined && <p className={styles.detail}>{problem}</p>}
    </div>
  );
}

function Reopening({
  name,
  reopening,
}: {
  readonly name: string;
  readonly reopening: NonNullable<OpenState['reopening']>;
}) {
  const elapsed = useElapsed(reopening.startedAt);
  const { phase } = reopening;
  return (
    <div className={styles.text} role="status">
      <p className={styles.title}>
        <NamedIn sentence={s.reopening(name)} name={name} />
        {/* The ticking seconds are not read out. */}
        <span aria-hidden="true"> {formatElapsed(elapsed)}</span>
      </p>
      <p className={styles.detail}>
        {phase ? strings.opening.phases[phase] : strings.opening.startingEngine}
      </p>
    </div>
  );
}

export function RecoveryBanner({
  state,
  onChangeMemory,
}: {
  readonly state: OpenState;
  readonly onChangeMemory: () => void;
}) {
  const banner = useFocusBack();
  const { reopening } = state;
  const { name } = state.project;
  return (
    <div ref={banner} className={styles.banner} data-area="banner">
      <TriangleAlert {...iconProps} size={18} className={styles.icon} />
      {reopening ? (
        <Reopening name={name} reopening={reopening} />
      ) : (
        <Stopped name={name} stop={state.stop ?? { crashes: 0 }} />
      )}
      {!reopening && state.stop?.outOfMemoryMb !== undefined && (
        <Button onPress={onChangeMemory}>{s.changeMemory}</Button>
      )}
      {/* One button for both, so that it keeps the focus. */}
      <Button
        variant="primary"
        onPress={() => {
          void (reopening
            ? window.forja.project.cancelOpen()
            : window.forja.project.recover());
        }}
      >
        {reopening ? strings.opening.cancel : s.restart}
      </Button>
    </div>
  );
}
