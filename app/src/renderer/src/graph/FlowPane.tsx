// The tab of a method's flow graph (S2-17): a toolbar, the graph and a legend. Its state is the
// store's, so it can go away and come back as it was.
import { Maximize, Minus, Plus } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { FLOW_MAX_BLOCKS } from '@shared/flow';
import { HistoryNav, VIEW_OPTIONS, type HistoryButtons } from '../code/CodePane';
import { formatCount } from '../format';
import { keysOf, matches } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { Button, IconButton } from '../ui/Button';
import { cx, iconProps } from '../ui/cx';
import { OddName } from '../ui/OddName';
import { Segmented } from '../ui/Segmented';
import { useHandOffFocus } from '../ui/useHandOffFocus';
import type { FlowDrawing, FlowText, FlowWay } from './flow-model';
import { flowMove } from './flow-navigate';
import { FlowScene } from './FlowScene';
import type { FlowSnapshot, FlowStore } from './flow-store';
import { GraphStage, type GraphStageHandle } from './GraphStage';
import { ExportButton, useImageExport } from './image-export';
import styles from './FlowPane.module.css';
import trace from './TracePane.module.css';

/** A graph still on its way after this long says so (a quick one never flashes it). */
const MAKING_AFTER_MS = 300;
const NOTHING_FOUND: ReadonlySet<number> = new Set();

export interface FlowPaneHandle {
  /** What the menu bar can do in the graph now (S2-23). */
  commands(): Partial<Record<'exportImage', () => void>>;
}

interface FlowPaneProps {
  readonly ref?: Ref<FlowPaneHandle> | undefined;
  readonly store: FlowStore;
  /** The method's name and its class's. */
  readonly name: string;
  readonly owner: string;
  /** Another tab is in front of it (Search): nothing here takes the code. */
  readonly behind: boolean;
  /** How many times the focus was asked to come to the tab's content. */
  readonly focusRequest: number;
  readonly history: HistoryButtons;
  readonly onOpen: (classId: string, line: FlowText) => void;
  /** Esc: the focus goes back to the tree. */
  readonly onLeave: () => void;
}

export function FlowPane({
  ref,
  store,
  name,
  owner,
  behind,
  focusRequest,
  history,
  onOpen,
  onLeave,
}: FlowPaneProps) {
  const state = useSyncExternalStore(store.subscribe, store.snapshot);
  const { drawing } = state;
  const pane = useRef<HTMLElement>(null);
  const canvas = useRef<GraphStageHandle>(null);
  const slow = useSlow(state.status === 'loading');
  const current = drawing ? currentOf(drawing, state.selected) : 0;
  const exported = useImageExport(store, drawing, 'flow', `flow-of-${name}`);
  useImperativeHandle(ref, () => ({
    commands: () => (exported.run ? { exportImage: exported.run } : {}),
  }));

  // Stable, so that panning redraws the transform alone and not every block.
  const latest = useRef({ drawing, onOpen, behind });
  useLayoutEffect(() => {
    latest.current = { drawing, onOpen, behind };
  });
  const select = useCallback(
    (id: string) => {
      store.select(id);
    },
    [store],
  );
  const openBox = useCallback((i: number) => {
    const { drawing: on, onOpen: open, behind: hidden } = latest.current;
    const line = on?.boxes[i]?.lines[0];
    if (on && line && !hidden) open(on.classId, line);
  }, []);

  // A block asked for from the code comes into sight, once there is a view to move.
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

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.nativeEvent.defaultPrevented) return;
    if (matches(e, 'exportImage')) {
      e.preventDefault();
      if (!e.repeat) exported.run?.();
      return;
    }
    if (e.key !== 'Escape' || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    onLeave();
  };

  return (
    <section
      ref={pane}
      tabIndex={-1}
      className={cx(trace.pane)}
      data-area="main"
      aria-label={strings.flow.region}
      onKeyDown={onKeyDown}
    >
      <div className={cx(trace.bar)}>
        <HistoryNav history={history} />
        <p className={cx(trace.what)}>
          {strings.flow.tab}{' '}
          <span className={cx(trace.value, 'ident')}>
            <OddName text={name} />
          </span>
          , {strings.flow.in}{' '}
          <span className={cx(trace.value, 'ident')}>
            <OddName text={owner} />
          </span>
        </p>
        <Segmented
          label={strings.flow.view}
          options={VIEW_OPTIONS}
          selected={state.view}
          onChange={(view) => {
            void store.show(view);
          }}
          shortcut={keysOf('switchView')}
        />
        <div className={cx(trace.zoom)}>
          <IconButton
            label={strings.flow.zoomOut}
            shortcut={['-']}
            isDisabled={!drawing}
            onPress={() => canvas.current?.zoom(-1)}
          >
            <Minus {...iconProps} />
          </IconButton>
          <IconButton
            label={strings.flow.zoomIn}
            shortcut={['+']}
            isDisabled={!drawing}
            onPress={() => canvas.current?.zoom(1)}
          >
            <Plus {...iconProps} />
          </IconButton>
          <IconButton
            label={strings.flow.fit}
            shortcut={['0']}
            isDisabled={!drawing}
            onPress={() => canvas.current?.fit()}
          >
            <Maximize {...iconProps} />
          </IconButton>
          <ExportButton run={exported.run} />
        </div>
      </div>
      <div className={cx(trace.body)}>
        <div className={cx(trace.main)}>
          <div className={cx(trace.stageBox)}>
            {drawing && (
              <GraphStage
                ref={canvas}
                drawing={drawing}
                view={state.transform}
                onView={(view) => {
                  store.setView(view);
                }}
                current={current}
                selected={state.selected}
                onSelect={select}
                move={(from, key) => flowMove(drawing, from, key)}
                label={strings.flow.graph}
                found={NOTHING_FOUND}
                // A new graph too big to fit opens around the block asked for.
                fitAround={drawing.boxes[current]}
              >
                {(scene) => (
                  <FlowScene
                    drawing={drawing}
                    region={scene.region}
                    labelled={scene.labelled}
                    current={current}
                    selected={state.selected}
                    onSelect={select}
                    onOpen={openBox}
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
        </div>
      </div>
      <div className={cx(trace.foot)}>
        {exported.problem !== null && (
          <span className={cx(trace.problem)} role="alert">
            {exported.problem}
          </span>
        )}
        {drawing && exported.problem === null && (
          <span role="status">
            {strings.flow.blocks(drawing.boxes.length, formatCount(drawing.boxes.length))}
            {drawing.left > 0 &&
              ` ${strings.flow.notShown(formatCount(FLOW_MAX_BLOCKS), drawing.left, formatCount(drawing.left))}`}
            {exported.said && ` ${exported.said}`}
          </span>
        )}
        <span className={cx(trace.grow)} />
        {drawing && <Legend lines={drawing.lines} />}
      </div>
    </section>
  );
}

/** What each line is, for those the drawing has. */
function Legend({ lines }: { readonly lines: readonly FlowWay[] }) {
  const has: Record<keyof typeof strings.flow.legend, boolean> = {
    yes: lines.some((l) => l.kind === 'yes' && !l.loop),
    no: lines.some((l) => l.kind === 'no' && !l.loop),
    loop: lines.some((l) => l.loop),
    throws: lines.some((l) => l.kind === 'throws'),
  };
  return (['yes', 'no', 'loop', 'throws'] as const).map(
    (id) =>
      has[id] && (
        <span key={id} className={cx(trace.legend, id === 'throws' ? styles.plain : styles[id], id === 'throws' && styles.throws)}>
          <svg aria-hidden="true">
            <line x1="0" y1="4" x2="30" y2="4" className={cx(styles.way)} />
          </svg>
          {strings.flow.legend[id]}
        </span>
      ),
  );
}

/** The selected box, or the start. */
function currentOf(drawing: FlowDrawing, selected: string | null): number {
  const at = drawing.boxes.findIndex((b) => b.id === selected);
  return at < 0 ? drawing.origin : at;
}

/** Whether `running` has lasted MAKING_AFTER_MS. */
function useSlow(running: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => {
      setSlow(true);
    }, MAKING_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [running]);
  return running && slow;
}

/** What there is to say about the graph itself, over the canvas. */
function Notice({
  state,
  slow,
  onAgain,
}: {
  readonly state: FlowSnapshot;
  readonly slow: boolean;
  readonly onAgain: () => void;
}) {
  const { status, drawing, error } = state;
  let text: string | null = null;
  let hint: string | null = null;
  switch (status) {
    case 'loading':
      if (slow) text = strings.flow.making;
      break;
    case 'failed':
      text = error === null ? strings.flow.unfinished : strings.flow.failed(error);
      break;
    case 'noCode':
      text = strings.flow.noCode;
      if (error !== strings.flow.noCodeReason) hint = error;
      break;
    case 'done':
      break;
  }
  if (text === null) return null;
  return (
    // One for each status, so that a button going away hands its focus to the pane.
    <NoticeBox key={status} over={drawing !== null}>
      <p>{text}</p>
      {hint && <p className={cx(trace.hint)}>{hint}</p>}
      {status === 'failed' && <Button onPress={onAgain}>{strings.flow.again}</Button>}
    </NoticeBox>
  );
}

function NoticeBox({ over, children }: { readonly over: boolean; readonly children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useHandOffFocus(box);
  return (
    <div ref={box} className={cx(trace.notice, over && trace.over)} role="status">
      {children}
    </div>
  );
}
