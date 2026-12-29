/**
 * Joins the pieces that come out of a process into lines, never keeping more than `max` bytes:
 * a longer line is left out whole and said through `onTooLong`.
 */
export function lineSplitter(
  max: number,
  onLine: (line: string) => void,
  onTooLong: () => void,
): (chunk: Buffer) => void {
  let pieces: Buffer[] = [];
  let size = 0;
  let skipping = false;
  return (chunk) => {
    let from = 0;
    for (let at = chunk.indexOf(10); at >= 0; at = chunk.indexOf(10, from)) {
      add(chunk.subarray(from, at));
      if (!skipping) onLine(Buffer.concat(pieces).toString('utf8'));
      pieces = [];
      size = 0;
      skipping = false;
      from = at + 1;
    }
    add(chunk.subarray(from));
  };

  function add(piece: Buffer): void {
    if (skipping || piece.length === 0) return;
    size += piece.length;
    if (size > max) {
      skipping = true;
      pieces = [];
      onTooLong();
      return;
    }
    pieces.push(piece);
  }
}
