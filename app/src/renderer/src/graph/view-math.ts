// The graph's zoom and pan (S3-16). The view is where the graph's corner is in the canvas, and its
// scale.

export const SCALE = { min: 0.25, max: 2 };
export const ZOOM_STEP = 1.25;
/** A new graph is not drawn smaller than this: its texts would not be read. */
export const READABLE = 0.75;
/** Below this the lines have no labels: nobody could read them. */
export const LABELLED = 0.5;

export interface View {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Rect extends Size {
  readonly x: number;
  readonly y: number;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** The same view at `scale`, keeping the point (`px`, `py`) of the canvas where it is. */
export function zoomTo(view: View, scale: number, px: number, py: number): View {
  const next = clamp(scale, SCALE.min, SCALE.max);
  const by = next / view.scale;
  return { scale: next, x: px - (px - view.x) * by, y: py - (py - view.y) * by };
}

/**
 * The whole graph in the canvas, never above 100 %. If it does not fit even at `smallest`, as much
 * as can be around `start`.
 */
export function fitView(
  graph: Size,
  canvas: Size,
  start: Rect,
  smallest = SCALE.min,
  margin = 24,
): View {
  const scale = clamp(
    Math.min(
      (canvas.width - 2 * margin) / graph.width,
      (canvas.height - 2 * margin) / graph.height,
    ),
    smallest,
    1,
  );
  const along = (size: number, room: number, centre: number) =>
    size * scale <= room - 2 * margin
      ? (room - size * scale) / 2
      : clamp(room / 2 - centre * scale, room - size * scale - margin, margin);
  return {
    scale,
    x: along(graph.width, canvas.width, start.x + start.width / 2),
    y: along(graph.height, canvas.height, start.y + start.height / 2),
  };
}

/** Beyond what is on screen, so that a short pan draws nothing new, and in steps of this. */
const REGION_STEP = 400;

/** The part of the graph to draw: what the canvas shows and some more. */
export function regionOf(view: View, canvas: Size): Rect {
  const along = (pan: number, room: number) => {
    const from = Math.floor(-pan / view.scale / REGION_STEP - 0.5) * REGION_STEP;
    const to = Math.ceil((room - pan) / view.scale / REGION_STEP + 0.5) * REGION_STEP;
    return [from, to - from] as const;
  };
  const [x, width] = along(view.x, canvas.width);
  const [y, height] = along(view.y, canvas.height);
  return { x, y, width, height };
}

/** A box a graph's stage moves between, and draws in its minimap. */
export interface StageBox extends Rect {
  readonly id: string;
}

/** What a stage knows of a graph, whatever it is of: its size, its boxes and where it starts. */
export interface StageDrawing extends Size {
  /** The index of the box it starts in. */
  readonly origin: number;
  readonly boxes: readonly StageBox[];
}

export const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The view moved no more than needed for `box` to be in the canvas. */
export function revealBox(view: View, box: Rect, canvas: Size, margin = 16): View {
  const along = (pan: number, from: number, size: number, room: number) => {
    const start = from * view.scale + pan;
    const end = start + size * view.scale;
    if (start < margin) return pan + margin - start;
    // A box wider than the canvas shows its start.
    if (end > room - margin) return pan - Math.min(end - (room - margin), start - margin);
    return pan;
  };
  return {
    scale: view.scale,
    x: along(view.x, box.x, box.width, canvas.width),
    y: along(view.y, box.y, box.height, canvas.height),
  };
}

/** The view after a new drawing: the box that was at `before` stays where it was on screen. */
export function keepAt(view: View, before: Rect, after: Rect): View {
  return {
    scale: view.scale,
    x: view.x + (before.x - after.x) * view.scale,
    y: view.y + (before.y - after.y) * view.scale,
  };
}

/**
 * The view moved so that `box` is not under what covers the bottom right `corner` of the canvas:
 * up or to the left, whichever is shorter and keeps the box inside.
 */
export function clearOf(view: View, box: Rect, canvas: Size, corner: Size, margin = 16): View {
  const left = box.x * view.scale + view.x;
  const top = box.y * view.scale + view.y;
  const dx = left + box.width * view.scale - (canvas.width - corner.width);
  const dy = top + box.height * view.scale - (canvas.height - corner.height);
  if (dx <= 0 || dy <= 0) return view;
  const up = top - dy >= margin;
  const across = left - dx >= margin;
  if (across && (!up || dx < dy)) return { ...view, x: view.x - dx };
  return up ? { ...view, y: view.y - dy } : view;
}
