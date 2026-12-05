import type { FileUIPart, ReasoningFileUIPart } from 'ai';

import FileIcon from '../icons/icons/FileIcon.js';
import { extensionLabel } from './attachment-kind.js';

export function FilePart({
  onOpen,
  part,
}: {
  /** Opens the file, as in the chat's side panel; without it, images show inline and other files download. */
  onOpen?: () => void;
  part: FileUIPart | ReasoningFileUIPart;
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
