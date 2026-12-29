// Renames (S3-01) on the way to the engine: what the window sends is checked, and what the project
// file keeps is given to an engine that has just opened the APK.
import { nameProblem } from '@shared/java-name';
import { isMarkNode, type Rename } from '@shared/project-file';
import { Methods, type RenamesSetParams, type RenamesSetResult } from '@shared/protocol';

export type EngineRequest = <R>(
  method: string,
  params?: object,
  signal?: AbortSignal,
) => Promise<R>;

/** `project:rename`: the session, a node and its name, or null to take the name back. */
export function parseRenameArgs(args: readonly unknown[]): [number, string, string | null] {
  const [session, node, name] = args;
  if (args.length !== 3 || typeof session !== 'number' || !Number.isSafeInteger(session)) {
    throw new Error('Expected a session, a node and a name');
  }
  if (!isMarkNode(node)) {
    throw new Error('Invalid node id');
  }
  // Whether a class can be called `var` is the engine's to say.
  if (name !== null && (typeof name !== 'string' || nameProblem(name) !== null)) {
    throw new Error('Not a Java name');
  }
  return [session, node, name];
}

/** `project:cancel-rename`: the session. */
export function parseCancelRenameArgs(args: readonly unknown[]): [number] {
  const [session] = args;
  if (args.length !== 1 || typeof session !== 'number' || !Number.isSafeInteger(session)) {
    throw new Error('Expected a session');
  }
  return [session];
}

/**
 * Gives the engine the project's renames, all at once; how many were not applied. A variable's id
 * is only good for the jadx that made it: those of another are kept back.
 */
export async function setAll(
  request: EngineRequest,
  renames: readonly Rename[],
  jadx: string,
): Promise<number> {
  const mine = renames.filter(
    (r) => !r.node.includes('#var:') || r.jadx === undefined || r.jadx === jadx,
  );
  const held = renames.length - mine.length;
  if (mine.length === 0) return held;
  const params: RenamesSetParams = { renames: mine.map(({ node, name }) => ({ node, name })) };
  const { refused } = await request<RenamesSetResult>(Methods.renamesSet, params);
  return held + refused.length;
}
