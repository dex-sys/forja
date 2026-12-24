import type { ProjectState } from '@shared/project';
import { MAX_NOTES, MAX_TEXT } from '@shared/project-file';
import {
  Methods,
  type NodeDescribeResult,
  type NodeDescription,
  type NoteAnchor,
  type NotePlace,
  type NotePlacesResult,
} from '@shared/protocol';
import { isCancelled, parseNodeIdArgs, type TreeEngine } from './tree-service';

type View = 'java' | 'smali';

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

const isId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_TEXT && !value.includes('\0');

function anchorOf(value: unknown): NoteAnchor {
  const { node, offset } = (value ?? {}) as Record<string, unknown>;
  if (!isId(node) || (offset !== null && !isNumber(offset))) throw new Error('Expected an anchor');
  return { node, offset };
}

function listOf<T>(value: unknown, entry: (v: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > MAX_NOTES) throw new Error('Expected a list');
  return (value as unknown[]).map(entry);
}

function idOf(value: unknown): string {
  if (!isId(value)) throw new Error('Invalid node id');
  return value;
}

function viewOf(value: unknown): View {
  if (value !== 'java' && value !== 'smali') throw new Error('Expected a view');
  return value;
}

function requestOf(args: readonly unknown[], length: number): number {
  const [request] = args;
  if (args.length !== length || !isNumber(request)) throw new Error('Expected a request number');
  return request;
}

/** `notes:anchor`: the request's number, a class, a view and a position in its code. */
export function parseAnchorArgs(args: readonly unknown[]): [number, string, View, number] {
  const request = requestOf(args, 4);
  const [, classId, view, position] = args;
  if (!isNumber(position)) throw new Error('Expected a position');
  return [request, parseNodeIdArgs([classId])[0], viewOf(view), position];
}

/** `notes:places`: the request's number, a class, a view and anchors. */
export function parsePlacesArgs(args: readonly unknown[]): [number, string, View, NoteAnchor[]] {
  const request = requestOf(args, 4);
  const [, classId, view, anchors] = args;
  return [request, parseNodeIdArgs([classId])[0], viewOf(view), listOf(anchors, anchorOf)];
}

/** `notes:describe`: the request's number and ids. */
export function parseDescribeArgs(args: readonly unknown[]): [number, string[]] {
  return [requestOf(args, 2), listOf(args[1], idOf)];
}

/** `notes:cancel`: the request's number. */
export function parseNotesCancelArgs(args: readonly unknown[]): [number] {
  return [requestOf(args, 1)];
}

/**
 * Asks the engine what notes and bookmarks are tied to, where the code shows them and what they
 * are on. Each
 * request has the renderer's number, to be cancelled by. An answer is for the project that was
 * open when asked: if another one opens meanwhile, it is `null`, as it is when cancelled.
 */
export class NotesService {
  readonly #engine: TreeEngine;
  readonly #state: () => ProjectState;
  readonly #asked = new Map<number, AbortController>();

  constructor(deps: { engine: TreeEngine; state: () => ProjectState }) {
    this.#engine = deps.engine;
    this.#state = deps.state;
  }

  async anchor(
    request: number,
    classId: string,
    view: View,
    position: number,
  ): Promise<NoteAnchor | null> {
    const found = await this.#ask<NoteAnchor>(request, Methods.noteAnchor, {
      classId,
      view,
      position,
    });
    // The engine leaves out what is null.
    return found && { node: found.node, offset: found.offset ?? null };
  }

  async places(
    request: number,
    classId: string,
    view: View,
    anchors: readonly NoteAnchor[],
  ): Promise<readonly (NotePlace | null)[] | null> {
    const found = await this.#ask<NotePlacesResult>(request, Methods.notePlaces, {
      classId,
      view,
      anchors,
    });
    return found?.places ?? null;
  }

  async describe(
    request: number,
    ids: readonly string[],
  ): Promise<readonly (NodeDescription | null)[] | null> {
    const found = await this.#ask<NodeDescribeResult>(request, Methods.nodeDescribe, { ids });
    return found?.nodes.map((n) => n && { ...n, params: n.params ?? null }) ?? null;
  }

  cancel(request: number): void {
    this.#asked.get(request)?.abort();
    this.#asked.delete(request);
  }

  async #ask<R>(request: number, method: string, params: object): Promise<R | null> {
    const state = this.#state();
    if (state.kind !== 'open') return null;
    const same = () => {
      const now = this.#state();
      return now.kind === 'open' && now.project === state.project;
    };
    this.cancel(request);
    const abort = new AbortController();
    this.#asked.set(request, abort);
    try {
      const result = await this.#engine.request<R>(method, params, abort.signal);
      return abort.signal.aborted || !same() ? null : result;
    } catch (e) {
      if (abort.signal.aborted || isCancelled(e) || !same()) return null;
      throw e;
    } finally {
      if (this.#asked.get(request) === abort) this.#asked.delete(request);
    }
  }
}
