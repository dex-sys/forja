import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { strings } from '../strings';
import { characterNames } from './character-names';
import { cx } from './cx';
import { codeLabel, isUnseen, placeTip, readPoints } from './odd-chars';
import { hideTip, scheduleTip, scrolledTip, tipStore, type Tip } from './odd-tip';
import styles from './OddTip.module.css';

/** More characters than these are counted, not listed. */
const LISTED = 8;

/** The element the event really came from, inside the editor's shadow root too. */
function source(event: Event): Element | null {
  const [first] = event.composedPath();
  return first instanceof Element ? first : null;
}

/** Listens for the whole app: what has `data-odd` under the pointer or in the focused row. */
function useTipTriggers() {
  useEffect(() => {
    const over = (e: PointerEvent) => {
      const marked = source(e)?.closest<HTMLElement>('[data-odd]');
      if (!marked) {
        hideTip('pointer');
        return;
      }
      scheduleTip('pointer', marked, () =>
        marked.isConnected
          ? {
              points: readPoints(marked.dataset.odd ?? ''),
              anchor: marked.getBoundingClientRect(),
            }
          : null,
      );
    };
    const out = (e: PointerEvent) => {
      if (e.relatedTarget === null) hideTip('pointer'); // out of the window
    };
    const focus = (e: FocusEvent) => {
      const row = source(e);
      // The keyboard's focus only: a click has the pointer's tip.
      if (!row?.matches('[role=row], [role=tab]') || !row.matches(':focus-visible')) return;
      scheduleTip('focus', row, () => {
        const marked = [...row.querySelectorAll<HTMLElement>('[data-odd]')];
        const [first] = marked;
        if (!first || !row.isConnected) return null;
        const points = new Set(marked.flatMap((m) => readPoints(m.dataset.odd ?? '')));
        return { points: [...points], anchor: first.getBoundingClientRect() };
      });
    };
    const blur = () => {
      hideTip('focus');
    };
    const hide = () => {
      hideTip();
    };
    const options = { capture: true, passive: true } as const;
    document.addEventListener('pointerover', over, options);
    document.addEventListener('pointerout', out, options);
    document.addEventListener('focusin', focus, options);
    document.addEventListener('focusout', blur, options);
    // Never prevented nor stopped: the tip takes no key from anyone.
    document.addEventListener('keydown', hide, options);
    document.addEventListener('pointerdown', hide, options);
    document.addEventListener('scroll', scrolledTip, options);
    document.addEventListener('wheel', scrolledTip, options);
    window.addEventListener('blur', hide);
    window.addEventListener('resize', hide);
    return () => {
      document.removeEventListener('pointerover', over, options);
      document.removeEventListener('pointerout', out, options);
      document.removeEventListener('focusin', focus, options);
      document.removeEventListener('focusout', blur, options);
      document.removeEventListener('keydown', hide, options);
      document.removeEventListener('pointerdown', hide, options);
      document.removeEventListener('scroll', scrolledTip, options);
      document.removeEventListener('wheel', scrolledTip, options);
      window.removeEventListener('blur', hide);
      window.removeEventListener('resize', hide);
    };
  }, []);
}

const askEngine = (points: number[]) => window.forja.text.characters(points);

function Bubble({ tip }: { readonly tip: Tip }) {
  const listed = tip.points.slice(0, LISTED);
  const rest = tip.points.length - listed.length;
  const box = useRef<HTMLDivElement>(null);
  const [names, setNames] = useState<ReadonlyMap<number, string> | null>(null);
  useEffect(() => {
    let live = true;
    void characterNames(listed, askEngine).then((found) => {
      if (live) setNames(new Map(found));
    });
    return () => {
      live = false;
    };
    // The bubble is keyed by its tip: its characters never change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Placed once measured, and again when the names widen it.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const at = placeTip(
      tip.anchor,
      { width: el.offsetWidth, height: el.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
    );
    el.style.left = `${String(at.left)}px`;
    el.style.top = `${String(at.top)}px`;
  });
  return (
    // Kept out of what a modal (Ctrl+N) hides from the rest of the page.
    <div ref={box} role="tooltip" className={cx(styles.tip)} data-react-aria-top-layer="">
      <ul className={cx(styles.list)}>
        {listed.map((point) => {
          const char = String.fromCodePoint(point);
          return (
            <li key={point} className={cx(styles.line)}>
              <span className={cx(styles.char, isUnseen(char) && styles.unseen)}>
                {isUnseen(char) ? '' : char}
              </span>
              <span className={cx(styles.code)}>{codeLabel(point)}</span>
              <span className={cx(styles.name)}>{names?.get(point)}</span>
            </li>
          );
        })}
      </ul>
      {rest > 0 && <p className={cx(styles.more)}>{strings.odd.more(rest)}</p>}
    </div>
  );
}

let shownCount = 0;
const keys = new WeakMap<Tip, number>();
function keyOf(tip: Tip): number {
  let key = keys.get(tip);
  if (key === undefined) keys.set(tip, (key = ++shownCount));
  return key;
}

/** Mounted once, beside the app. */
export function OddTip() {
  useTipTriggers();
  const tip = useSyncExternalStore(tipStore.subscribe, tipStore.current);
  return tip && createPortal(<Bubble key={keyOf(tip)} tip={tip} />, document.body);
}
