// "Export the image…" of a graph (S2-19): the user says where, the worker paints the whole graph
// in the format chosen and the main process writes it.
import { ImageDown } from 'lucide-react';
import { useRef, useState } from 'react';
import { ipcErrorMessage } from '../ipc';
import { keysOf } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { IconButton } from '../ui/Button';
import { iconProps } from '../ui/cx';
import { pictureInWorker } from './draw-client';
import type { PictureSource } from './picture';

type Kind = PictureSource['kind'];
type DrawingOf<K extends Kind> = Extract<PictureSource, { kind: K }>['drawing'];

/** What is said of an export, for the drawing it was made of. */
interface Said {
  readonly drawing: object;
  readonly text: string;
  readonly failed: boolean;
}

export function useImageExport<K extends Kind>(drawing: DrawingOf<K> | null, kind: K, name: string) {
  const [said, setSaid] = useState<Said | null>(null);
  const busy = useRef(false);
  const exportImage = async (of: DrawingOf<K>) => {
    if (busy.current) return;
    busy.current = true;
    setSaid(null);
    try {
      const format = await window.forja.picture.choose(name);
      if (!format) return;
      setSaid({ drawing: of, text: strings.picture.exporting, failed: false });
      const { image, percent } = await pictureInWorker({ kind, drawing: of } as PictureSource, format);
      await window.forja.picture.save(image);
      setSaid({
        drawing: of,
        text: percent < 100 ? strings.picture.scaled(percent) : strings.picture.exported,
        failed: false,
      });
    } catch (e) {
      setSaid({ drawing: of, text: strings.picture.failed(ipcErrorMessage(e)), failed: true });
    } finally {
      busy.current = false;
    }
  };
  // Another drawing takes away what was said of the one before.
  const now = said?.drawing === drawing ? said : null;
  return {
    run: drawing ? () => void exportImage(drawing) : undefined,
    said: now && !now.failed ? now.text : null,
    problem: now?.failed ? now.text : null,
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
