// The boxes with a note being written (S3-05), and the scripts (S5-05): what is in them is saved
// before their project goes.
const boxes = new Set<() => unknown>();

/** `save` saves what is written in a box that is open, now or once its promise ends; returns how to forget it. */
export function onSaveDrafts(save: () => unknown): () => void {
  boxes.add(save);
  return () => {
    boxes.delete(save);
  };
}

export async function saveDrafts(): Promise<void> {
  await Promise.allSettled([...boxes].map((save) => save()));
}
