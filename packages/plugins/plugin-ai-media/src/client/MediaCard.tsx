'use client';

import './MediaCard.css';

import { toast } from '@frogbotai/ui/admin';
import {
  ToolActionsContext,
  ToolCard,
  ToolCardLineContext,
  toolCardStatus,
  type ToolRendererProps,
  useToolApprovalFooter,
} from '@frogbotai/ui/chat/tools';
import { type KeyboardEvent, use, useRef, useState } from 'react';

import type { MediaFile } from '../types.js';
import { FileMedia } from './FileMedia.js';
import { fileBlob, useLookup } from './lookup.js';
import {
  aspectOf,
  Caption,
  Failure,
  failureTitle,
  frameStyle,
  type Input,
  Placeholder,
  ratioOf,
} from './MediaFrame.js';
import { assetId, useOpen } from './open.js';

function isFile(value: unknown): value is MediaFile {
  if (!value || typeof value !== 'object') return false;
  const file = value as Partial<MediaFile>;

  return (
    (typeof file.id === 'string' || typeof file.id === 'number') &&
    typeof file.collection === 'string' &&
    typeof file.filename === 'string'
  );
}

function filesOf(output: unknown): MediaFile[] {
  const files = (output as { files?: unknown } | undefined)?.files;

  return Array.isArray(files) ? files.filter(isFile) : [];
}

function useEdit(file: MediaFile): (() => void) | undefined {
  const actions = use(ToolActionsContext);
  const lookup = useLookup();
  const attach = actions?.isReadonly ? undefined : actions?.attachFiles;

  if (!attach) return undefined;

  const stored = assetId(file.pointer);
  const fail = () => toast.error('Couldn’t attach the image to your message.');

  return () => {
    const attached = stored
      ? lookup(file).then(({ url, type }) =>
          attach([
            {
              reference: {
                id: file.id,
                filename: file.filename,
                mediaType: type ?? 'image/png',
              },
              preview: url,
            },
          ]),
        )
      : fileBlob(lookup, file).then((blob) =>
          attach([new File([blob], file.filename, { type: blob.type })]),
        );

    attached.then((ok) => (ok ? undefined : fail()), fail);
  };
}

function Shown({ file, input, label }: { file: MediaFile; input: Input; label: string }) {
  const open = useOpen(file);
  const edit = useEdit(file);
  const image = <FileMedia alt={file.alt} className="fb-media-card__image" file={file} />;

  return (
    <div className="fb-media-card__frame" style={frameStyle(aspectOf(input, file))}>
      {open ? (
        <button
          aria-label={`Open ${label} beside the chat`}
          className="fb-media-card__open fb-slide-none"
          type="button"
          onClick={open}
        >
          {image}
        </button>
      ) : (
        image
      )}
      {edit ? (
        <button
          aria-label={`Edit ${label}`}
          className="fb-media-card__edit fb-slide-none"
          type="button"
          onClick={edit}
        >
          Edit
        </button>
      ) : null}
    </div>
  );
}

const RAIL_KEYS: Record<string, (index: number, count: number) => number> = {
  ArrowDown: (index, count) => Math.min(count - 1, index + 1),
  ArrowUp: (index) => Math.max(0, index - 1),
  Home: () => 0,
  End: (_, count) => count - 1,
};

function Gallery({
  files,
  input,
  selected,
  onSelect,
}: {
  files: MediaFile[];
  input: Input;
  selected: number;
  onSelect: (index: number) => void;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const current = files[selected];

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const move = RAIL_KEYS[event.key];
    if (!move) return;

    event.preventDefault();
    const next = move(selected, files.length);

    onSelect(next);
    rail.current?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
  };

  return (
    <div className="fb-media-card__gallery">
      <div className="fb-media-card__main">
        <Shown
          key={`${current.collection}/${current.id}`}
          file={current}
          input={input}
          label={`generated image ${selected + 1}`}
        />
      </div>
      <div ref={rail} aria-label="Generated images" className="fb-media-card__rail" role="group">
        {files.map((file, index) => (
          <button
            key={`${file.collection}/${file.id}`}
            aria-label={`Show generated image ${index + 1}`}
            aria-pressed={index === selected}
            className="fb-media-card__thumb fb-slide-none"
            tabIndex={index === selected ? 0 : -1}
            type="button"
            onClick={() => onSelect(index)}
            onKeyDown={onKeyDown}
          >
            <FileMedia alt="" className="fb-media-card__thumb-image" file={file} />
          </button>
        ))}
      </div>
    </div>
  );
}

function PendingGallery({
  input,
  label,
  startedAt,
  wanted,
}: {
  input: Input;
  label: string;
  startedAt: number;
  wanted: number;
}) {
  return (
    <div className="fb-media-card__gallery">
      <div className="fb-media-card__main">
        <Placeholder input={input} label={label} startedAt={startedAt} />
      </div>
      <div aria-hidden className="fb-media-card__rail">
        {Array.from({ length: wanted }, (_, index) => (
          <span key={index} className="fb-media-card__thumb fb-media-card__thumb--pending" />
        ))}
      </div>
    </div>
  );
}

function count(n: number, one: string, many: string): string {
  return n === 1 ? one : many.replace('#', String(n));
}

/**
 * The chat card for `generate_image`, as in the approved mockups: while the images are made, a
 * placeholder of the image's shape with a progress bar; then the image itself, which opens beside
 * the chat on a click and has Edit on it. A failure shows in the image's place with Try again. The
 * prompt is small text under the image, with Copy prompt and Download.
 */
export function MediaCard({ part }: ToolRendererProps) {
  const actions = use(ToolActionsContext);
  const approval = useToolApprovalFooter(part);
  const line = use(ToolCardLineContext);
  const [startedAt] = useState(() => Date.now());
  const [chosen, setChosen] = useState(0);
  const input = (part.input ?? {}) as Input;
  const status = toolCardStatus(part, actions?.aborted);
  const files = part.state === 'output-available' ? filesOf(part.output) : [];
  const wanted = Math.max(1, Math.min(input.n ?? 1, 4));
  const editing = (input.references?.length ?? 0) > 0;
  const selected = Math.min(chosen, Math.max(0, files.length - 1));

  const working = editing
    ? count(wanted, 'Editing image', 'Editing # images')
    : count(wanted, 'Creating image', 'Creating # images');

  const body =
    status === 'running' ? (
      wanted === 1 ? (
        <Placeholder input={input} label={`${working}…`} startedAt={startedAt} />
      ) : (
        <PendingGallery input={input} label={`${working}…`} startedAt={startedAt} wanted={wanted} />
      )
    ) : status === 'error' || status === 'stopped' ? (
      <Failure
        error={part.state === 'output-error' ? part.errorText : undefined}
        input={input}
        title={failureTitle(
          'Image',
          part.state === 'output-error' ? part.errorText : undefined,
          status === 'stopped',
        )}
      />
    ) : files.length === 1 ? (
      <Shown file={files[0]} input={input} label={files[0].alt || 'the generated image'} />
    ) : files.length > 1 ? (
      <Gallery files={files} input={input} selected={selected} onSelect={setChosen} />
    ) : null;

  return (
    <ToolCard
      className="fb-media-card"
      data-part="tool"
      defaultOpen={!line}
      footer={approval}
      icon="image"
      status={status}
      subtitle={ratioOf(input)}
      title={status === 'running' ? working : 'Generate image'}
    >
      <div className="fb-media-card__body">
        {body}
        <Caption file={files[selected]} prompt={input.prompt} />
      </div>
    </ToolCard>
  );
}
