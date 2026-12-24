// The maths of the minimap (S3-18): the whole graph, small, in a corner of the canvas.
import { overlaps, type Rect, type Size, type View } from './view-math';

/** The most it takes, without its padding; the graph keeps its proportions inside. */
export const MINIMAP = { width: 180, height: 120 };
/** A long thin graph still has somewhere to point at. */
const MINIMAP_MIN = 48;
/** From its panel to the corner of the canvas. */
export const MINIMAP_GAP = 8;

export interface Minimap {
  /** Of the panel. */
  readonly width: number;
  readonly height: number;
  /** Pixels of the minimap for each of the graph. */
  readonly scale: number;
  /** Where the graph's corner is in the panel. */
  readonly x: number;
  readonly y: number;
}

export function minimapOf(graph: Size): Minimap {
  const scale = Math.min(MINIMAP.width / graph.width, MINIMAP.height / graph.height, 1);
  const width = Math.max(MINIMAP_MIN, Math.round(graph.width * scale));
  const height = Math.max(MINIMAP_MIN, Math.round(graph.height * scale));
  return {
    width,
    height,
    scale,
    x: (width - graph.width * scale) / 2,
    y: (height - graph.height * scale) / 2,
  };
}

/** What the canvas shows, in the graph's measures. */
const shownBy = (view: View, canvas: Size): Rect => ({
  x: -view.x / view.scale,
  y: -view.y / view.scale,
  width: canvas.width / view.scale,
  height: canvas.height / view.scale,
});

/** Only a graph that is not all in sight has a minimap. */
export function needsMinimap(graph: Size, view: View, canvas: Size): boolean {
  const seen = shownBy(view, canvas);
  // Half a pixel of rounding is nothing to show.
  const slack = 0.5 / view.scale;
  return (
    seen.x > slack ||
    seen.y > slack ||
    seen.x + seen.width < graph.width - slack ||
    seen.y + seen.height < graph.height - slack
  );
}

/** The rectangle for what the canvas shows, cut at the edges of the panel. */
export function shownRect(map: Minimap, view: View, canvas: Size): Rect {
  const seen = shownBy(view, canvas);
  const left = map.x + seen.x * map.scale;
  const top = map.y + seen.y * map.scale;
  const panel = { x: 0, y: 0, width: map.width, height: map.height };
  const rect = { x: left, y: top, width: seen.width * map.scale, height: seen.height * map.scale };
  // All of the graph out of sight: a sliver at that side.
  const x = Math.min(Math.max(rect.x, 0), map.width - 2);
  const y = Math.min(Math.max(rect.y, 0), map.height - 2);
  if (!overlaps(rect, panel)) return { x, y, width: 2, height: 2 };
  return {
    x,
    y,
    width: Math.max(2, Math.min(rect.x + rect.width, map.width) - x),
    height: Math.max(2, Math.min(rect.y + rect.height, map.height) - y),
  };
}

/** The view with the point (`px`, `py`) of the panel in the centre of the canvas. */
export function viewAt(
  map: Minimap,
  view: View,
  canvas: Size,
  graph: Size,
  px: number,
  py: number,
): View {
  const along = (at: number, from: number, size: number, room: number) => {
    const point = Math.max(0, Math.min(size, (at - from) / map.scale));
    return room / 2 - point * view.scale;
  };
  return {
    scale: view.scale,
    x: along(px, map.x, graph.width, canvas.width),
    y: along(py, map.y, graph.height, canvas.height),
  };
}
