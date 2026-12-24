// The boxes with a note being written (S3-05): what is in them is saved before its project goes.
const boxes = new Set<() => void>();

/** `save` saves what is written in a box that is open; returns how to forget it. */
export function onSaveDrafts(save: () => void): () => void {
  boxes.add(save);
  return () => {
    boxes.delete(save);
  };
}

export function saveDrafts(): void {
  for (const save of [...boxes]) save();
}
