// The list of the licences pane: its groups and its filter. Pure, so it is tested.
import type { LicenceComponent, LicenceGroup } from '@shared/about';

export type ListGroup = Exclude<LicenceGroup, 'font'>;

const ORDER: readonly ListGroup[] = ['forja', 'app', 'engine', 'jre', 'electron'];

/** The components whose name, version or licence holds `query`, by group; fonts are the app's. */
export function licenceGroups(
  components: readonly LicenceComponent[],
  query: string,
): readonly { readonly group: ListGroup; readonly rows: readonly LicenceComponent[] }[] {
  const wanted = query.trim().toLowerCase();
  const found = components.filter((c) =>
    [c.name, c.version, c.licence].some((v) => v?.toLowerCase().includes(wanted)),
  );
  return ORDER.flatMap((group) => {
    const rows = found.filter((c) => (c.group === 'font' ? 'app' : c.group) === group);
    return rows.length > 0 ? [{ group, rows }] : [];
  });
}

/** Lines of a block of the text shown. */
const BLOCK_LINES = 40;

/**
 * A long text in blocks of whole lines: the browser lays out only those in sight, which keeps
 * the longest one (some 130 KB) quick to show (RNF-01).
 */
export function textBlocks(text: string): readonly string[] {
  const lines = text.split(/(?<=\n)/);
  const blocks: string[] = [];
  for (let at = 0; at < lines.length; at += BLOCK_LINES) {
    blocks.push(lines.slice(at, at + BLOCK_LINES).join(''));
  }
  return blocks;
}
