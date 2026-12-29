// The calls around one function, opened by hand box by box (S2-19): its toolbar, the graph, the
// details of the selected box and what there is to say of it.
import { Redo2, Undo2 } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useImperativeHandle,
  useRef,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type Ref,
} from 'react';
import { AROUND_MAX } from '@shared/calls';
import type { CallNode, CallsWayName, TracePlaceResult } from '@shared/protocol';
import { HistoryNav, type HistoryButtons } from '../code/CodePane';
import { FindBar } from '../code/FindBar';
import { formatCount } from '../format';
import { keysOf, matches } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { Button, IconButton } from '../ui/Button';
import { cx, iconProps } from '../ui/cx';
import { OddName } from '../ui/OddName';
import { callsMove } from './calls-navigate';
import { CallsScene } from './CallsScene';
import type { EgoDrawing } from './ego-model';
import type { EgoSnapshot, EgoStore } from './ego-store';
import {
  CallDetails,
  CertaintyLegend,
  isLoneEscape,
  useCodeLinks,
  useGraphFind,
  ZoomButtons,
} from './graph-parts';
import { boxOf, GraphStage, type GraphStageHandle } from './GraphStage';
import { ExportButton, useImageExport } from './image-export';
import { NoticeBox, useSlow } from './TracePane';
import styles from './TracePane.module.css';

export interface EgoPaneHandle {
  /** What the menu bar can do in the graph now (S2-23). */
  commands(): Partial<Record<'find' | 'findNext' | 'findPrevious' | 'exportImage', () => void>>;
}

export interface EgoPaneProps {
  readonly store: EgoStore;
  readonly name: string;
  readonly ref?: Ref<EgoPaneHandle> | undefined;
  /** Another tab is in front: nothing here takes the code. */
  readonly behind: boolean;
  /** Takes the focus when it changes. */
  readonly focusRequest: number;
  readonly history: HistoryButtons;
  /** A function's declaration, or a place where a call is made. */
  readonly onOpen: (placed: TracePlaceResult) => void;
  readonly onFlow: (node: CallNode) => void;
  /** Esc: the focus goes back to the tree. */
  readonly onLeave: () => void;
}

export function EgoPane({
  store,
  name,
  behind,
  focusRequest,
  history,
  onOpen,
  onFlow,
  onLeave,
  ref,
}: EgoPaneProps) {
  const state = useSyncExternalStore(store.subscribe, store.snapshot);
  const { drawing } = state;
  const pane = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<GraphStageHandle>(null);
  const slow = useSlow(state.status === 'loading');
  const current = drawing ? currentOf(drawing, state.selected) : 0;

  const { problem, stopWaiting, openPlace, openDeclaration, showFlow, pressFunction, openLine } =
    useCodeLinks({ drawing, behind, onOpen, onFlow });
  // The counts that arrive make another drawing of the same boxes.
  const shown = useMemo(() => drawing?.boxes.map((b) => b.id).join('\n'), [drawing]);
  const exported = useImageExport(store, drawing, 'ego', `calls-of-${name}`, shown);
  const select = useCallback(
    (id: string) => {
      store.select(id);
    },
    [store],
  );
  const openSide = useCallback(
    (id: string, way: CallsWayName) => {
      stopWaiting();
      store.open(id, way);
    },
    [store, stopWaiting],
  );
  const remove = useCallback(
    (id: string) => {
      store.remove(id);
      canvas.current?.focus();
    },
    [store],
  );
  // Brought back by the history after its tab was closed, it goes on with what was missing.
  useEffect(() => {
    void store.load();
  }, [store]);

  // What was asked to be seen comes into sight, once there is a view to move.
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

  /** The keys of the graph and of its boxes; only while the focus is in it. */
  const onGraphKey = (e: ReactKeyboardEvent): boolean => {
    if (!(e.target instanceof Node) || !stage.current?.contains(e.target)) return false;
    if (matches(e, 'egoUndo')) store.undo();
    else if (matches(e, 'egoRedo')) store.redo();
    else {
      const i = boxOf(e.target);
      const box = i === null ? undefined : drawing?.boxes[i];
      if (i === null || !box) return false;
      // A side button answers Space by itself.
      const onBox = e.target instanceof Element && e.target.closest('[data-box]') !== null;
      if (matches(e, 'egoCallers')) openSide(box.id, 'callers');
      else if (matches(e, 'egoCallees')) openSide(box.id, 'callees');
      else if (matches(e, 'egoRemove')) store.remove(box.id);
      else if (onBox && matches(e, 'callsFlow')) {
        if (!e.repeat) showFlow(i);
      } else return false;
    }
    return true;
  };

  // The graph's keys, Find and the image; Esc closes the bar, or else goes back to the tree.
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.nativeEvent.defaultPrevented) return;
    if (matches(e, 'exportImage')) {
      if (!e.repeat) exported.run?.();
    } else if (!onGraphKey(e) && !find.onKey(e)) {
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
      aria-label={strings.ego.region}
      onKeyDown={onKeyDown}
    >
      <div className={cx(styles.bar)}>
        <HistoryNav history={history} />
        <p className={cx(styles.what)}>
          {strings.ego.tab}{' '}
          <span className={cx(styles.value, 'ident')}>
            <OddName text={name} />
          </span>
        </p>
        <ZoomButtons canvas={canvas} disabled={!drawing}>
          <IconButton
            label={strings.ego.undo}
            shortcut={keysOf('egoUndo')}
            isDisabled={!state.canUndo}
            onPress={() => {
              store.undo();
              // On its last step the button is off, and would lose the focus (#198).
              if (!store.snapshot().canUndo) canvas.current?.focus();
            }}
          >
            <Undo2 {...iconProps} />
          </IconButton>
          <IconButton
            label={strings.ego.redo}
            shortcut={keysOf('egoRedo')}
            isDisabled={!state.canRedo}
            onPress={() => {
              store.redo();
              if (!store.snapshot().canRedo) canvas.current?.focus();
            }}
          >
            <Redo2 {...iconProps} />
          </IconButton>
          <ExportButton run={exported.run} />
        </ZoomButtons>
      </div>
      <div className={cx(styles.body)}>
        {find.bar && <FindBar {...find.bar} />}
        <div className={cx(styles.main)}>
          <div ref={stage} className={cx(styles.stageBox)}>
            {drawing && (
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
                label={strings.ego.graph}
                found={find.marked}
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
                    onPress={pressFunction}
                    onDouble={showFlow}
                    onOpenLine={openLine}
                    onSide={openSide}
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
              onRemove={remove}
            />
          )}
        </div>
      </div>
      <div className={cx(styles.foot)}>
        {(problem ?? exported.problem) !== null ? (
          <span className={cx(styles.problem)} role="alert">
            {problem ?? exported.problem}
          </span>
        ) : (
          drawing && (
            <span role="status">
              {summary(drawing, state.limit)}
              {exported.said && ` ${exported.said}`}
            </span>
          )
        )}
        <span className={cx(styles.grow)} />
        <CertaintyLegend />
      </div>
    </section>
  );
}

/** The selected box, or the start. */
function currentOf(drawing: EgoDrawing, selected: string | null): number {
  const at = drawing.boxes.findIndex((b) => b.id === selected);
  return at < 0 ? drawing.origin : at;
}

function summary({ nodes }: EgoDrawing, limit: EgoSnapshot['limit']): string {
  const parts = [strings.calls.functions(nodes.length, formatCount(nodes.length))];
  if (limit === 'full') parts.push(strings.ego.full(formatCount(AROUND_MAX)));
  if (limit === 'partial') parts.push(strings.calls.partial);
  return parts.join(' ');
}

/** What there is to say about the graph itself, over the canvas. */
function Notice({
  state: { status, drawing, error },
  slow,
  onAgain,
}: {
  readonly state: EgoSnapshot;
  readonly slow: boolean;
  readonly onAgain: () => void;
}) {
  let text: string | null = null;
  if (status === 'loading' && slow) text = strings.calls.making;
  if (status === 'failed') {
    text = error === null ? strings.calls.unfinished : strings.calls.failed(error);
  }
  if (text === null) return null;
  return (
    // One for each status, so that a button going away hands its focus to the pane.
    <NoticeBox key={status} over={drawing !== null}>
      <p>{text}</p>
      {status === 'failed' && <Button onPress={onAgain}>{strings.calls.again}</Button>}
    </NoticeBox>
  );
}
