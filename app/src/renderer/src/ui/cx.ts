/** Joins class names, skipping the empty ones. */
export function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(' ');
}

/** Lucide strokes at the design system size (§5): 16 px, stroke 1.6, decorative. */
export const iconProps = { size: 16, strokeWidth: 1.6, 'aria-hidden': true } as const;
