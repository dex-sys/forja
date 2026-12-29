import { useEffect, useRef, useState } from "react";
import { ENGINE_STOPPED } from "@shared/project";
import type { TreeNode } from "@shared/protocol";
import { engineStopped, useEngine } from "../engine/engine-life";
import { ipcErrorMessage } from "../ipc";
import {
  sortGroups,
  stoppedFrom,
  type UsageGroup,
  type UsagesProgress,
  type UsagesRequest,
} from "./usages";

/** Classes searched at once: the engine decompiles them, and the code on screen must not wait. */
export const USAGES_CONCURRENCY = 2;

export interface UsagesState {
  readonly groups: readonly UsageGroup[];
  readonly progress: UsagesProgress;
  /** Classes the engine could not search (one that fails to decompile). */
  readonly failed: number;
  /** Some uses may be missing: jadx wrote a constant by name where its lists do not say. */
  readonly partial: boolean;
  /** Classes that use it in the bytecode, and whose Java does not name it (#100). */
  readonly unwritten: readonly TreeNode[];
  /** Stops the search where it is; what was found stays. */
  readonly stop: () => void;
}

/**
 * Runs a search for usages (S2-04): the engine says which classes to search, then each is searched
 * on its own, USAGES_CONCURRENCY at a time, and its usages show as soon as they arrive. A new
 * request, closing the panel or Stop cancels whatever is still in the engine.
 */
export function useUsages(request: UsagesRequest | null): UsagesState {
  const [state, setState] = useState<
    Omit<UsagesState, "stop"> & { readonly of: UsagesRequest | null }
  >({
    of: null,
    groups: [],
    progress: { kind: "starting" },
    failed: 0,
    partial: false,
    unwritten: [],
  });
  const stopRef = useRef<() => void>(() => undefined);
  // A search the engine stopped under is run again when it is back (S3-11).
  const { life } = useEngine();
  const [again, setAgain] = useState({ life, times: 0 });
  if (again.life !== life) {
    const lost = state.progress.kind === "failed" && state.progress.error === ENGINE_STOPPED;
    setAgain({ life, times: again.times + (lost ? 1 : 0) });
  }
  const { times } = again;

  useEffect(() => {
    if (!request) return;
    // Read through a function: after an await, TypeScript would still take it for true.
    const run = { live: true };
    const isLive = () => run.live;
    const set = (next: Omit<UsagesState, "stop">) => {
      if (run.live) setState({ of: request, ...next });
    };
    // The run ends where it is, what was found stays; nothing after this changes the panel.
    const halt = () => {
      run.live = false;
      setState((s) =>
        s.of === request ? { ...s, progress: stoppedFrom(s.progress) } : s,
      );
    };
    stopRef.current = () => {
      if (!run.live) return;
      void window.forja.code.stopUsages();
      halt();
    };

    if (request.local) {
      const { classNode, places } = request.local;
      set({
        groups: places.length > 0 ? [{ classNode, places }] : [],
        progress: { kind: "done", total: 1 },
        failed: 0,
        partial: false,
        unwritten: [],
      });
      return () => {
        run.live = false;
      };
    }

    set({
      groups: [],
      progress: { kind: "starting" },
      failed: 0,
      partial: false,
      unwritten: [],
    });
    const { nodeId } = request.target;
    void (async () => {
      let started;
      try {
        started = await window.forja.code.usages(
          nodeId,
          request.everywhere === true,
        );
      } catch (e) {
        set({
          groups: [],
          progress: { kind: "failed", error: ipcErrorMessage(e) },
          failed: 0,
          partial: false,
          unwritten: [],
        });
        return;
      }
      if (!isLive()) return;
      if (!started) {
        halt(); // the main process ended it: another search, another project
        return;
      }
      const { search, classes, partial } = started;
      const used = new Set(started.used);
      const order = classes.map((c) => c.id);
      const rank = new Map(order.map((id, i) => [id, i]));
      let groups: UsageGroup[] = [];
      let unwritten: readonly TreeNode[] = [];
      let done = 0;
      let failed = 0;
      let next = 0;
      set({
        groups,
        progress: { kind: "searching", done, total: classes.length },
        failed,
        partial,
        unwritten,
      });
      const worker = async () => {
        while (isLive() && next < classes.length) {
          const classNode = classes[next++];
          if (!classNode) return;
          try {
            const found = await window.forja.code.usagesIn(
              search,
              nodeId,
              classNode.id,
            );
            if (!found) {
              // The search is over in the main process: stopped, replaced or another project.
              if (isLive()) halt();
              return;
            }
            if (found.places.length > 0) {
              groups = sortGroups(
                [...groups, { classNode, places: found.places }],
                order,
              );
            } else if (used.has(classNode.id)) {
              unwritten = [...unwritten, classNode].sort(
                (a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0),
              );
            }
          } catch (e) {
            if (engineStopped(e)) {
              // Every class left would fail the same: the search failed, not them.
              if (!isLive()) return;
              run.live = false;
              setState((s) =>
                s.of === request
                  ? { ...s, progress: { kind: "failed", error: ENGINE_STOPPED } }
                  : s,
              );
              return;
            }
            failed++;
          }
          done++;
          set({
            groups,
            progress: { kind: "searching", done, total: classes.length },
            failed,
            partial,
            unwritten,
          });
        }
      };
      await Promise.all(Array.from({ length: USAGES_CONCURRENCY }, worker));
      if (isLive() && done === classes.length) {
        set({
          groups,
          progress: { kind: "done", total: classes.length },
          failed,
          partial,
          unwritten,
        });
      }
    })();
    return () => {
      if (run.live) void window.forja.code.stopUsages();
      run.live = false;
    };
  }, [request, times]);

  const current = state.of === request ? state : null;
  return {
    groups: current?.groups ?? [],
    progress: current?.progress ?? { kind: "starting" },
    failed: current?.failed ?? 0,
    partial: current?.partial ?? false,
    unwritten: current?.unwritten ?? [],
    stop: () => {
      stopRef.current();
    },
  };
}
