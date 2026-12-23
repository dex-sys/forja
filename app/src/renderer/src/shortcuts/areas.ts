/**
 * Where F6 goes (S2-12): the area `by` steps from `current` among `count`, round. From no area
 * (`current` -1), the first.
 */
export function nextArea(count: number, current: number, by: 1 | -1): number {
  if (count === 0) return -1;
  if (current < 0) return 0;
  return (current + by + count) % count;
}
