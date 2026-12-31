import { NOT_IN_APK, type ProjectState } from '@shared/project';
import {
  ErrorCodes,
  Methods,
  type ApkSummaryResult,
  type ClassCodeResult,
  type MethodSignatureResult,
  type ProgressParams,
  type ProjectSummary,
  type ResourceContentResult,
} from '@shared/protocol';
import type { ClassProgress } from '@shared/code';
import type { HookedMethod } from '@shared/project';
import { isCancelled, type TreeEngine } from './tree-service';

const isUnknown = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === ErrorCodes.NodeNotFound;

/**
 * Decompiled code (and smali, S2-09) of the open project, for the renderer. Like the tree, it answers for the
 * project that was open when asked: `null` if another one opened meanwhile.
 *
 * Only the class on screen matters, so a new request cancels the previous one, which answers
 * `null`. A cancelled decompile that has not started never runs; one already running finishes
 * (jadx cannot stop a class halfway) and stays in the engine's cache, so a class the user left is
 * quick if they come back to it.
 */
export class CodeService {
  readonly #engine: TreeEngine;
  readonly #state: () => ProjectState;
  /** The last request of each kind: what is on screen, and the smali of a place to go to. */
  readonly #current: Partial<Record<'screen' | 'beside', AbortController | undefined>> = {};

  /** The class being decompiled for the screen, and the token its progress comes with. */
  #telling: { readonly token: string; readonly classId: string } | undefined;
  #next = 0;

  constructor(deps: {
    engine: TreeEngine & { onProgress(listener: (p: ProgressParams) => void): () => void };
    state: () => ProjectState;
    /** Told only of the class on its way to the screen. */
    onProgress: (progress: ClassProgress) => void;
  }) {
    this.#engine = deps.engine;
    this.#state = deps.state;
    deps.engine.onProgress(({ token, value: { kind, percentage } }) => {
      if (token !== this.#telling?.token || kind !== 'report' || percentage === undefined) return;
      deps.onProgress({ classId: this.#telling.classId, whole: percentage / 100 });
    });
  }

  /** The code of the top-level class that holds `classId`; `null` if the project changed. */
  async classCode(classId: string): Promise<ClassCodeResult | null> {
    const telling = { token: `class-${String(this.#next++)}`, classId };
    const asked = this.#code(Methods.classCode, { classId, progressToken: telling.token });
    this.#telling = telling;
    try {
      return await asked;
    } finally {
      if (this.#telling === telling) this.#telling = undefined;
    }
  }

  /**
   * The smali of the top-level class that holds `classId` (S2-09). The class on screen is one,
   * in Java or in smali: either request cancels the last of both.
   */
  classSmali(classId: string): Promise<ClassCodeResult | null> {
    return this.#code(Methods.classSmali, classId);
  }

  /**
   * The same, to find a place in it (#100): it is not on screen yet, and may not get there, so
   * what is on its way to the screen goes on.
   */
  smaliBeside(classId: string): Promise<ClassCodeResult | null> {
    return this.#code(Methods.classSmali, classId, 'beside');
  }

  /**
   * A file of the APK's resources (S2-10). It is on screen where a class would be: asking for it
   * cancels the last class asked for, and the other way round.
   */
  resourceContent(nodeId: string): Promise<ResourceContentResult | null> {
    return this.#code<ResourceContentResult>(Methods.resourceContent, { nodeId });
  }

  /**
   * A method as a Frida script names it (S3-06); `'unknown'` if it is not one of the APK, `null`
   * if the project changed. It is beside the code on screen: neither cancels the other.
   */
  async signature(methodId: string): Promise<HookedMethod | 'unknown' | null> {
    const project = this.#openProject();
    try {
      const result = await this.#engine.request<MethodSignatureResult>(Methods.methodSignature, {
        methodId,
      });
      const process = await this.#processOf(result.className);
      return this.#stillOpen(project) ? { ...result, process } : null;
    } catch (e) {
      if (!this.#stillOpen(project)) return null;
      if (isUnknown(e)) return 'unknown';
      throw e;
    }
  }

  /**
   * The process that the Manifest gives to a component, or to what is inside of one, if it is not the
   * main one: Frida does not see it from there (#260).
   */
  async #processOf(className: string): Promise<string | null> {
    // Without it there is a hook all the same.
    const summary = await this.#engine.request<ApkSummaryResult>(Methods.apkSummary).catch(() => null);
    const runs = (name: string) => name === className || className.startsWith(`${name}$`);
    return summary?.processes.find((p) => p.classes.some(runs))?.name ?? null;
  }

  async #code<T = ClassCodeResult>(
    method: string,
    params: string | object,
    kind: 'screen' | 'beside' = 'screen',
  ): Promise<T | null> {
    const project = this.#openProject();
    this.#current[kind]?.abort();
    const abort = new AbortController();
    this.#current[kind] = abort;
    try {
      const result = await this.#engine.request<T>(
        method,
        typeof params === 'string' ? { classId: params } : params,
        abort.signal,
      );
      return abort.signal.aborted || !this.#stillOpen(project) ? null : result;
    } catch (e) {
      if (abort.signal.aborted || isCancelled(e)) return null;
      // A tab of another version of the APK (S3-03).
      if (isUnknown(e) && method !== Methods.resourceContent) {
        throw new Error(NOT_IN_APK, { cause: e });
      }
      throw e;
    } finally {
      if (this.#current[kind] === abort) this.#current[kind] = undefined;
    }
  }

  #openProject(): ProjectSummary {
    const state = this.#state();
    if (state.kind !== 'open') throw new Error('No APK is open.');
    return state.project;
  }

  #stillOpen(project: ProjectSummary): boolean {
    const state = this.#state();
    return state.kind === 'open' && state.project === project;
  }
}
