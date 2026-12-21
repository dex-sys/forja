import {
  Binary,
  Braces,
  Cpu,
  File,
  FileArchive,
  FileBadge,
  FileCode,
  FileImage,
  FilePlay,
  FileText,
  Folder,
  FolderTree,
  Table,
  Type,
  type LucideIcon,
} from 'lucide-react';
import type { ResourceType } from '@shared/protocol';
import { strings } from '../strings';
import { cx, iconProps } from './cx';
import styles from './FileGlyph.module.css';

/** What a row of the resources is: the node that holds them, a folder, or a file of a type. */
export type FileGlyphKind = 'resources' | 'folder' | ResourceType;

const ICON: Record<FileGlyphKind, LucideIcon> = {
  resources: FolderTree,
  folder: Folder,
  manifest: FileBadge,
  xml: FileCode,
  table: Table,
  image: FileImage,
  text: FileText,
  json: Braces,
  dex: Binary,
  native: Cpu,
  font: Type,
  archive: FileArchive,
  media: FilePlay,
  other: File,
};

/** A file's type; one the engine may add later (or none) is a plain file. */
export function fileGlyphKind(type: string | undefined): ResourceType {
  const known = type !== undefined && type in ICON && type !== 'resources' && type !== 'folder';
  return known ? (type as ResourceType) : 'other';
}

/**
 * The kind of a file of the APK (S2-10), as a 16×16 outline icon where symbols have their letter
 * (KindGlyph). Muted, but for the Manifest, which is the one most looked for. Screen readers hear
 * the file's kind; a folder's is left to its row, which says it expands.
 */
export function FileGlyph({ kind }: { readonly kind: FileGlyphKind }) {
  const Icon = ICON[kind];
  const label = kind === 'folder' || kind === 'resources' ? undefined : strings.fileType[kind];
  return (
    <span
      className={cx(styles.glyph, styles[kind])}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <Icon {...iconProps} size={14} />
    </span>
  );
}
