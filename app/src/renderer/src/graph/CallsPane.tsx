// The tab of a class's calls (S2-18): a toolbar, the graph, the details of one box and a legend.
// Its state is the store's, so it can go away and come back as it was.
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type Ref,
} from 'react';
import { CALLS_MAX } from '@shared/calls';
import type { CallNode, TracePlaceResult } from '@shared/protocol';
import { HistoryNav, type HistoryButtons } from '../code/CodePane';
import { FindBar } from '../code/FindBar';
import { formatCount } from '../format';
import { matches } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import { OddName } from '../ui/OddName';
import type { CallsDrawing } from './calls-model';
import { callsMove } from './calls-navigate';
import { CallsScene } from './CallsScene';
import type { CallsSnapshot, CallsStore } from './calls-store';
import {
  CallDetails,
  CertaintyLegend,
  isLoneEscape,
  useCodeLinks,
  useGraphFind,
  ZoomButtons,
} from './graph-parts';
import { GraphStage, type GraphStageHandle } from './GraphStage';
import { ExportButton, useImageExport } from './image-export';
import { FilterToggle, NoticeBox, useSlow } from './TracePane';
import styles from './TracePane.module.css';

export interface CallsPaneHandle {
  /** What the menu bar can do in the graph now (S2-23). */
  commands(): Partial<Record<'find' | 'findNext' | 'findPrevious' | 'exportImage', () => void>>;
}

interface CallsPaneProps {
  readonly ref?: Ref<CallsPaneHandle>;
  readonly store: CallsStore;
  /** The class's name. */
  readonly name: string;
  /** Another tab is in front of it (Search): nothing here takes the code. */
  readonly behind: boolean;
  /** How many times the focus was asked to come to the tab's content. */
  readonly focusRequest: number;
  readonly history: HistoryButtons;
  /** A function's declaration, or a place where a call is made. */
  readonly onOpen: (placed: TracePlaceResult) => void;
  readonly onFlow: (node: CallNode) => void;
  /** Esc: the focus goes back to the tree. */
  readonly onLeave: () => void;
}

export function CallsPane({
  store,
  name,
  behind,
  focusRequest,
  history,
  onOpen,
  onFlow,
  onLeave,
  ref,
}: CallsPaneProps) {
  const state = useSyncExternalStore(store.subscribe, store.snapshot);
  const { drawing } = state;
  const pane = useRef<HTMLElement>(null);
  const canvas = useRef<GraphStageHandle>(null);
  const slow = useSlow(state.status === 'loading');
  const current = drawing ? currentOf(drawing, state.selected) : 0;

  const links = useCodeLinks({ drawing, behind, onOpen, onFlow });
  const { problem, stopWaiting, openPlace, openDeclaration, showFlow, pressFunction, openLine } =
    links;
  const exported = useImageExport(
    store,
    drawing && drawing.boxes.length > 0 ? drawing : null,
    'calls',
    `calls-in-${name}`,
  );
  const press = useCallback(
    (i: number, clicks: number) => {
      const box = store.snapshot().drawing?.boxes[i];
      if (box?.kind === 'class') {
        stopWaiting();
        // The second click of a double click would undo the first.
        if (clicks < 2) store.toggle(box.id);
      } else pressFunction(i, clicks);
    },
    [store, stopWaiting, pressFunction],
  );
  const toggle = useCallback(
    (id: string) => {
      store.toggle(id);
    },
    [store],
  );
  const select = useCallback(
    (id: string) => {
      store.select(id);
    },
    [store],
  );
  // A function asked for from the code comes into sight, once there is a view to move.
  useEffect(() => {
    if (!state.reveal || !state.transform || !drawing) return;
    canvas.current?.show(current);
    store.revealed();
  }, [store, state.reveal, state.transform, drawing, current]);

  // The focus comes to the graph when the tab does; while there is no graph yet the pane holds
  // it, and hands it on when the graph arrives.
  const seen = useRef<number | null>(null);
  useEffect(() => {
    const asked = seen.current !== focusRequest;
    seen.current = focusRequest;
    if (!asked && document.activeElement !== pane.current) return;
    if (canvas.current) canvas.current.focus();
    else pane.current?.focus();
  }, [focusRequest, drawing]);

  const find = useGraphFind({
    drawing,
    find: state.find,
    current,
    canvas,
    setFind: (change) => {
      store.setFind(change);
    },
    select,
  });
  useImperativeHandle(ref, () => ({
    commands: () =>
      drawing
        ? {
            find: find.openFind,
            findNext: () => {
              find.stepFind(1);
            },
            findPrevious: () => {
              find.stepFind(-1);
            },
            ...(exported.run && { exportImage: exported.run }),
          }
        : {},
  }));

  // The keys of a box: E folds its class, Space shows its flow graph.
  const onBoxKey = (e: ReactKeyboardEvent): boolean => {
    const at = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-box]') : null;
    const box = at ? drawing?.boxes[Number(at.dataset.box)] : undefined;
    if (!at || !box) return false;
    if (matches(e, 'callsUnfold')) {
      if (!e.repeat) store.toggle(box.id);
    } else if (box.kind === 'function' && matches(e, 'callsFlow')) {
      if (!e.repeat) showFlow(Number(at.dataset.box));
    } else return false;
    return true;
  };

  // Find and the image; Esc closes the bar, or else goes back to the tree.
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.nativeEvent.defaultPrevented) return;
    if (matches(e, 'exportImage')) {
      if (!e.repeat) exported.run?.();
    } else if (!find.onKey(e)) {
      if (!isLoneEscape(e)) return;
      onLeave();
    }
    e.preventDefault();
  };

  return (
    <section
      ref={pane}
      tabIndex={-1}
      className={cx(styles.pane)}
      data-area="main"
      aria-label={strings.calls.region}
      onKeyDown={onKeyDown}
    >
      <div className={cx(styles.bar)}>
        <HistoryNav history={history} />
        <p className={cx(styles.what)}>
          {strings.calls.tab}{' '}
          <span className={cx(styles.value, 'ident')}>
            <OddName text={name} />
          </span>
        </p>
        <div className={cx(styles.filters)} role="group" aria-label={strings.calls.filters}>
          <FilterToggle
            label={strings.calls.others}
            isSelected={state.filter.others}
            onChange={(others) => {
              store.setFilter({ others });
            }}
          />
          <FilterToggle
            label={strings.calls.libraries}
            isSelected={state.filter.libraries}
            onChange={(libraries) => {
              store.setFilter({ libraries });
            }}
          />
        </div>
        <ZoomButtons canvas={canvas} disabled={!drawing}>
          <ExportButton run={exported.run} />
        </ZoomButtons>
      </div>
      <div className={cx(styles.body)}>
        {find.bar && <FindBar {...find.bar} />}
        <div className={cx(styles.main)}>
          <div className={cx(styles.stageBox)}>
            {drawing && drawing.boxes.length > 0 && (
              <GraphStage
                ref={canvas}
                drawing={drawing}
                view={state.transform}
                onView={(view) => {
                  // The pointer is doing something else than opening.
                  stopWaiting();
                  store.setView(view);
                }}
                current={current}
                selected={state.selected}
                onSelect={select}
                move={(from, key) => callsMove(drawing, from, key)}
                onKey={onBoxKey}
                label={strings.calls.graph}
                found={find.marked}
                // A new graph too big to fit opens around the function asked for.
                fitAround={drawing.boxes[current]}
              >
                {(scene) => (
                  <CallsScene
                    drawing={drawing}
                    region={scene.region}
                    labelled={scene.labelled}
                    current={current}
                    selected={state.selected}
                    found={scene.found}
                    onSelect={select}
                    onPress={press}
                    onDouble={showFlow}
                    onOpenLine={openLine}
                  />
                )}
              </GraphStage>
            )}
            <Notice
              state={state}
              slow={slow}
              onAgain={() => {
                pane.current?.focus();
                void store.retry();
              }}
            />
          </div>
          {drawing && (
            <CallDetails
              drawing={drawing}
              index={current}
              onDeclaration={openDeclaration}
              onPlace={openPlace}
              onFlow={showFlow}
              onToggle={toggle}
            />
          )}
        </div>
      </div>
      <div className={cx(styles.foot)}>
        {(problem ?? exported.problem) !== null && (
          <span className={cx(styles.problem)} role="alert">
            {problem ?? exported.problem}
          </span>
        )}
        {drawing && problem === null && exported.problem === null && (
          <span role="status">
            {summary(drawing)}
            {exported.said && ` ${exported.said}`}
          </span>
        )}
        <span className={cx(styles.grow)} />
        <CertaintyLegend />
      </div>
    </section>
  );
}

/** The selected box, or the start. */
function currentOf(drawing: CallsDrawing, selected: string | null): number {
  const at = drawing.boxes.findIndex((b) => b.id === selected);
  return at < 0 ? drawing.origin : at;
}

function summary({ nodes, hidden, left, partial }: CallsDrawing): string {
  const functions = nodes.length - hidden;
  const parts = [strings.calls.functions(functions, formatCount(functions))];
  if (hidden > 0) parts.push(strings.trace.hidden(hidden));
  if (left > 0) {
    parts.push(strings.calls.notShown(formatCount(CALLS_MAX), left, formatCount(left)));
  }
  if (partial) parts.push(strings.calls.partial);
  return parts.join(' ');
}

/** What there is to say about the graph itself, over the canvas. */
function Notice({
  state,
  slow,
  onAgain,
}: {
  readonly state: CallsSnapshot;
  readonly slow: boolean;
  readonly onAgain: () => void;
}) {
  const { status, drawing, error } = state;
  let text: string | null = null;
  switch (status) {
    case 'loading':
      if (slow) text = strings.calls.making;
      break;
    case 'failed':
      text = error === null ? strings.calls.unfinished : strings.calls.failed(error);
      break;
    case 'done':
      if (drawing?.boxes.length === 0) text = strings.calls.empty;
      break;
  }
  if (text === null) return null;
  return (
    // One for each status, so that a button going away hands its focus to the pane.
    <NoticeBox key={status} over={drawing !== null && drawing.boxes.length > 0}>
      <p>{text}</p>
      {status === 'failed' && <Button onPress={onAgain}>{strings.calls.again}</Button>}
    </NoticeBox>
  );
}
