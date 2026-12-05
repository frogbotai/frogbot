import {
  FileIcon,
  FolderIcon,
  ImageIcon,
  MessageSquareTextIcon,
  VideoIcon,
} from '@frogbotai/ui/icons';

import type { DriveEntry } from '../types.js';
import { fileKind } from './format.js';

/** The icon for a file or folder row. */
export function EntryIcon({ entry }: { entry: Pick<DriveEntry, 'kind' | 'mimeType' | 'name'> }) {
  const kind = fileKind(entry);
  const className = `fb-drive__icon fb-drive__icon--${kind.toLowerCase()}`;

  if (kind === 'Folder') return <FolderIcon aria-hidden className={className} />;
  if (kind === 'Image') return <ImageIcon aria-hidden className={className} />;
  if (kind === 'Video') return <VideoIcon aria-hidden className={className} />;
  if (kind === 'Document' || kind === 'Text') {
    return <MessageSquareTextIcon aria-hidden className={className} />;
  }

  return <FileIcon aria-hidden className={className} />;
}
