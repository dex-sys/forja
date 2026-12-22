import { useState, type Ref } from 'react';
import {
  RESOURCE_IMAGE_LIMIT,
  RESOURCE_TEXT_LIMIT,
  type ResourceContentResult,
  type TreeNode,
} from '@shared/protocol';
import { formatBytes } from '../format';
import { strings } from '../strings';
import { cx } from '../ui/cx';
import { FileGlyph, fileGlyphKind } from '../ui/FileGlyph';
import { OddName } from '../ui/OddName';
import styles from './ResourceView.module.css';

/** A small image is enlarged up to this many pixels on its longer side… */
const ENLARGE_TO = 128;
/** …by at most this whole factor. */
const MAX_FACTOR = 8;

/**
 * How much to enlarge an image: by a whole factor, so each of its pixels stays a sharp square,
 * up to ENLARGE_TO on its longer side. A launcher icon of 48 px shows at 2×; one of 16 at 8×.
 */
export function enlargement(width: number, height: number): number {
  const side = Math.max(width, height);
  if (side <= 0) return 1;
  return Math.max(1, Math.min(MAX_FACTOR, Math.floor(ENLARGE_TO / side)));
}

/** Where a resource file is: its path in the APK, from its id. */
export function resourcePath(node: TreeNode): string {
  return node.id.slice(node.id.indexOf(':') + 1);
}

/**
 * An image of the APK (S2-10) on a checkerboard, so its transparent parts show as such. Small
 * ones are enlarged (see `enlargement`) and say so; large ones scroll. Focusable, to scroll it with
 * the keyboard and to keep Esc going back to the tree.
 */
export function ImageView({
  node,
  resource,
  viewRef,
}: {
  readonly node: TreeNode;
  readonly resource: ResourceContentResult;
  readonly viewRef: Ref<HTMLDivElement>;
}) {
  const [natural, setNatural] = useState<{ readonly w: number; readonly h: number } | null>(null);
  // Its first bytes said image, but Chromium could not decode it.
  const [broken, setBroken] = useState(false);
  const factor = natural ? enlargement(natural.w, natural.h) : 1;
  const src = `data:${resource.mime ?? 'application/octet-stream'};base64,${resource.data ?? ''}`;
  return (
    <div className={cx(styles.image)}>
      <div
        ref={viewRef}
        className={cx(styles.stage)}
        tabIndex={0}
        role="group"
        aria-label={node.name}
      >
        <img
          key={resource.nodeId}
          className={cx(styles.picture, factor > 1 && styles.pixelated)}
          src={src}
          alt={node.name}
          {...(natural ? { width: natural.w * factor, height: natural.h * factor } : {})}
          onLoad={(e) => {
            const img = e.currentTarget;
            setNatural({ w: img.naturalWidth, h: img.naturalHeight });
          }}
          onError={() => {
            setBroken(true);
          }}
        />
      </div>
      <p className={cx(styles.caption)}>
        {natural && (
          <span className={cx(styles.strong)}>{strings.resource.dimensions(natural.w, natural.h)}</span>
        )}
        <span>{strings.fileType.image}</span>
        <span>{formatBytes(resource.size)}</span>
        {factor > 1 && <span>{strings.resource.enlarged(factor)}</span>}
        {broken && <span>{strings.resource.undecodable}</span>}
      </p>
    </div>
  );
}

/**
 * A file of the APK that Forja does not open (S2-10, decision of the PO): what it is, its size
 * and where it is. Bytecode, native libraries, fonts, archives; and text or images over the
 * limits (RNF-18).
 */
export function FileCard({
  node,
  resource,
  viewRef,
}: {
  readonly node: TreeNode;
  readonly resource: ResourceContentResult;
  readonly viewRef: Ref<HTMLDivElement>;
}) {
  const path = resourcePath(node);
  // A type this app does not know (a newer engine's) is a plain file.
  const kind = fileGlyphKind(resource.type);
  const limit = resource.type === 'image' ? RESOURCE_IMAGE_LIMIT : RESOURCE_TEXT_LIMIT;
  const hint = resource.tooLarge
    ? strings.resource.tooLarge(formatBytes(limit))
    : resource.type === 'dex'
      ? strings.resource.dex
      : resource.type === 'image'
        ? strings.resource.notAnImage
        : strings.resource.binary;
  return (
    <div className={cx(styles.cardArea)}>
      <section
        ref={viewRef}
        className={cx(styles.card)}
        tabIndex={0}
        aria-label={node.name}
      >
        <header className={cx(styles.head)}>
          <span className={cx(styles.icon)}>
            <FileGlyph kind={kind} />
          </span>
          <div className={cx(styles.titles)}>
            <h2 className={cx(styles.name, 'ident')}>
              <OddName text={node.name} />
            </h2>
            <p className={cx(styles.kind)}>{strings.fileType[kind]}</p>
          </div>
        </header>
        <dl className={cx(styles.facts)}>
          <dt>{strings.resource.size}</dt>
          <dd>{resource.size < 0 ? strings.resource.unknownSize : formatBytes(resource.size)}</dd>
          <dt>{strings.resource.path}</dt>
          <dd className="ident">
            <OddName text={path} />
          </dd>
          {resource.apkPath && (
            <>
              <dt>{strings.resource.apkPath}</dt>
              <dd className="ident">
                <OddName text={resource.apkPath} />
              </dd>
            </>
          )}
        </dl>
        <p className={cx(styles.hint)}>{hint}</p>
      </section>
    </div>
  );
}
