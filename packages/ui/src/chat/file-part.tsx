import type { FileUIPart, ReasoningFileUIPart } from 'ai';

import FileIcon from '../icons/icons/FileIcon.js';
import { AttachmentCard } from './attachment-card.js';
import { extensionLabel, officeKind } from './attachment-kind.js';

export function FilePart({
  onOpen,
  part,
  size,
  variant = 'inline',
}: {
  /** Opens the file, as in the chat's side panel; without it, images show inline and other files download. */
  onOpen?: () => void;
  /** The file. A part without a `url` needs `onOpen`. */
  part: (Omit<FileUIPart, 'url'> & { url?: string }) | ReasoningFileUIPart;
  /** The file's size in bytes, for the tile's large-file tag. */
  size?: number;
  /** How non-image files render: `'tile'` matches sent attachment cards, `'inline'` keeps a compact pill/link. */
  variant?: 'inline' | 'tile';
}) {
  const filename = part.type === 'file' ? part.filename : undefined;
  const label =
    filename || (part.type === 'reasoning-file' ? 'Reasoning attachment' : 'Attachment');

  if (part.mediaType.startsWith('image/')) {
    const figure = (
      <figure data-part={part.type} className="fb-file-part fb-file-part--image">
        <img src={part.url} alt={label} className="fb-file-part__image" />
        {filename && <figcaption className="fb-file-part__caption">{filename}</figcaption>}
      </figure>
    );

    if (!onOpen) return figure;

    return (
      <button
        aria-label={`Open ${label}`}
        className="fb-file-part__open fb-slide-up-1"
        onClick={onOpen}
        type="button"
      >
        {figure}
      </button>
    );
  }

  if (variant === 'tile') {
    const tag =
      officeKind({ mediaType: part.mediaType, filename })?.toUpperCase() ??
      extensionLabel(filename);

    return (
      <AttachmentCard
        name={label}
        state="ready"
        typeLabel={tag}
        size={size}
        onOpen={onOpen}
        href={onOpen ? undefined : part.url}
        download={onOpen ? undefined : filename}
      />
    );
  }

  if (onOpen) {
    return (
      <button
        aria-label={`Open ${label}`}
        data-part={part.type}
        className="fb-file-part fb-file-part--download fb-file-part__open fb-slide-up-1"
        onClick={onOpen}
        type="button"
      >
        <FileIcon aria-hidden className="fb-file-part__icon" size={16} />
        <span className="fb-file-part__name">{label}</span>
        {extensionLabel(filename) ? (
          <span className="fb-file-part__tag">{extensionLabel(filename)}</span>
        ) : null}
      </button>
    );
  }

  return (
    <a
      data-part={part.type}
      href={part.url}
      download={filename}
      className="fb-file-part fb-file-part--download"
    >
      {label}
    </a>
  );
}
