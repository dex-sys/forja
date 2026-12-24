// "Export the image…" of a graph (S2-19), for the panes that draw one.
import { ImageDown } from 'lucide-react';
import { useLayoutEffect, useSyncExternalStore } from 'react';
import { keysOf } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { IconButton } from '../ui/Button';
import { iconProps } from '../ui/cx';
import { pictureInWorker } from './draw-client';
import { ImageExport } from './image-export-store';
import type { PictureSource } from './picture';

type Kind = PictureSource['kind'];
type DrawingOf<K extends Kind> = Extract<PictureSource, { kind: K }>['drawing'];

/** The export of each graph, by its store. */
const all = new WeakMap<object, ImageExport>();

function exportOf(graph: object): ImageExport {
  let found = all.get(graph);
  if (!found) {
    found = new ImageExport({
      choose: (name) => window.forja.picture.choose(name),
      make: pictureInWorker,
      save: (file, image) => window.forja.picture.save(file, image),
    });
    all.set(graph, found);
  }
  return found;
}

/**
 * The export of the graph of store `graph`. What is said of it stays while `about` is the same:
 * by default, the drawing.
 */
export function useImageExport<K extends Kind>(
  graph: object,
  drawing: DrawingOf<K> | null,
  kind: K,
  name: string,
  about: unknown = drawing,
) {
  const made = exportOf(graph);
  useSyncExternalStore(made.subscribe, made.snapshot);
  useLayoutEffect(() => {
    made.on(about);
  }, [made, about]);
  const said = made.of(about);
  return {
    run: drawing
      ? () => void made.run({ kind, drawing } as unknown as PictureSource, name)
      : undefined,
    said: said && !said.failed ? said.text : null,
    problem: said?.failed ? said.text : null,
  };
}

export function ExportButton({ run }: { readonly run: (() => void) | undefined }) {
  return (
    <IconButton
      label={strings.picture.button}
      shortcut={keysOf('exportImage')}
      isDisabled={!run}
      onPress={() => run?.()}
    >
      <ImageDown {...iconProps} />
    </IconButton>
  );
}
