'use client';

import './MediaCard.css';

import { Button, useSidePanel } from '@frogbotai/ui';
import { toast, useConfig } from '@frogbotai/ui/admin';
import { fileEntry, recordEntry, useChatProvider } from '@frogbotai/ui/chat';
import {
  ToolActionsContext,
  ToolCard,
  ToolCardLineContext,
  toolCardStatus,
  type ToolRendererProps,
  useToolApprovalFooter,
} from '@frogbotai/ui/chat/tools';
import { type CSSProperties, type KeyboardEvent,
  type ReactNode, use, useEffect, useRef, useState } from 'react';

import { useProgress } from './progress.js';

export type File = {
  id: number | string;
  collection: string;
  pointer?: string;
  filename: string;
  alt: string;
  width?: number;
  height?: number;
};

export type Input = {
  prompt?: string;
  n?: number;
  size?: string;
  aspectRatio?: string;
  references?: unknown[];
};

const ASSET = /^asset:(.+)$/;
const MAX_LOAD_RETRIES = 2;
const RETRY_DELAY_MS = 500;
const COPIED_MS = 2000;

export function isFile(value: unknown): value is File {
  if (!value || typeof value !== 'object') return false;
  const file = value as Partial<File>;

  return (
    (typeof file.id === 'string' || typeof file.id === 'number') &&
    typeof file.collection === 'string' &&
    typeof file.filename === 'string'
  );
}

function filesOf(output: unknown): File[] {
  const files = (output as { files?: unknown } | undefined)?.files;

  return Array.isArray(files) ? files.filter(isFile) : [];
}

function ratioOf(input: Input): string | undefined {
  return input.aspectRatio ?? input.size;
}

export function aspectOf(input: Input, file?: File): number {
  if (file?.width && file.height) return file.width / file.height;

  const [width, height] = (ratioOf(input)?.replace('x', ':') ?? '1:1').split(':').map(Number);

  return width > 0 && height > 0 ? width / height : 1;
}

export function frameStyle(aspect: number): CSSProperties {
  const maxWidth = aspect < 1.01 ? '25rem' : aspect <= 2 ? '30rem' : '100%';

  return { aspectRatio: String(aspect), maxWidth };
}

class LookupError extends Error {
  constructor(readonly retry: boolean) {
    super('Image unavailable');
  }
}

async function lookupURL(path: string, signal?: AbortSignal): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(path, { credentials: 'include', signal });

      if (!response.ok) throw new LookupError(response.status >= 500 || response.status === 429);

      const doc = (await response.json()) as { url?: unknown };

      if (typeof doc.url !== 'string') throw new LookupError(false);

      return doc.url;
    } catch (error) {
      const retry = error instanceof LookupError ? error.retry : !signal?.aborted;

      if (!retry || attempt >= MAX_LOAD_RETRIES) throw error;

      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS * (attempt + 1)));
    }
  }
}

type Named = Pick<File, 'collection' | 'id'>;

function useLookup(): (file: Named, signal?: AbortSignal) => Promise<string> {
  const { config } = useConfig();

  return ({ collection, id }, signal) =>
    lookupURL(
      `${config.serverURL}${config.routes.api}/${encodeURIComponent(collection)}/${encodeURIComponent(String(id))}?depth=0`,
      signal,
    );
}

type Loaded = { key: string; url?: string; failed?: boolean };

export function useFileURL({ collection, id }: Named): Loaded {
  const lookup = useLookup();
  const key = `${collection}/${id}`;
  const [loaded, setLoaded] = useState<Loaded>({ key });
  const lookupRef = useRef(lookup);

  useEffect(() => {
    lookupRef.current = lookup;
  });

  useEffect(() => {
    const controller = new AbortController();

    lookupRef.current({ collection, id }, controller.signal).then(
      (url) => setLoaded({ key, url }),
      () => {
        if (!controller.signal.aborted) setLoaded({ key, failed: true });
      },
    );

    return () => controller.abort();
  }, [collection, id, key]);

  return loaded.key === key ? loaded : { key };
}

async function fileBlob(lookup: ReturnType<typeof useLookup>, file: File): Promise<Blob> {
  const response = await fetch(await lookup(file), { credentials: 'include' });

  if (!response.ok) throw new Error(`The file answered ${response.status}.`);

  return response.blob();
}

function FileImage({ file, className }: { file: File; className: string }) {
  const loaded = useFileURL(file);
  const [attempt, setAttempt] = useState(0);

  if (loaded.failed || attempt > MAX_LOAD_RETRIES) {
    return <span className="fb-media-card__missing">Image unavailable</span>;
  }

  if (!loaded.url) return null;

  const src =
    attempt === 0
      ? loaded.url
      : `${loaded.url}${loaded.url.includes('?') ? '&' : '?'}retry=${attempt}`;

  return (
    <img
      key={src}
      className={className}
      src={src}
      alt={file.alt}
      onError={() => setAttempt((count) => count + 1)}
    />
  );
}

export function useOpen(file: File | undefined): (() => void) | undefined {
  const panel = useSidePanel();
  const provider = useChatProvider();

  if (!file || !panel) return undefined;

  const asset = file.pointer && ASSET.exec(file.pointer)?.[1];

  if (asset) return () => panel.open(fileEntry({ id: asset, name: file.filename }));

  return provider?.recordPanel
    ? () => panel.open(recordEntry({ collection: file.collection, id: file.id, label: file.alt }))
    : undefined;
}

const IMAGE_TYPES: Record<string, string> = {
  gif: 'image/gif',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

function imageType(filename: string): string {
  return IMAGE_TYPES[filename.split('.').pop()?.toLowerCase() ?? ''] ?? 'image/png';
}

function useEdit(file: File): (() => void) | undefined {
  const actions = use(ToolActionsContext);
  const lookup = useLookup();
  const attach = actions?.isReadonly ? undefined : actions?.attachFiles;

  if (!attach) return undefined;

  const stored = file.pointer && ASSET.test(file.pointer);
  const fail = () => toast.error('Couldn’t attach the image to your message.');

  return () => {
    const attached = stored
      ? lookup(file).then((preview) =>
          attach([
            {
              reference: {
                id: file.id,
                filename: file.filename,
                mediaType: imageType(file.filename),
              },
              preview,
            },
          ]),
        )
      : fileBlob(lookup, file).then((blob) =>
          attach([
            new globalThis.File([blob], file.filename, {
              type: blob.type || imageType(file.filename),
            }),
          ]),
        );

    attached.then((ok) => (ok ? undefined : fail()), fail);
  };
}

function Shown({ file, input, label }: { file: File; input: Input; label: string }) {
  const open = useOpen(file);
  const edit = useEdit(file);
  const image = <FileImage className="fb-media-card__image" file={file} />;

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

export function Placeholder({
  children,
  expectedMs,
  input,
  label,
  startedAt,
}: {
  children?: ReactNode;
  expectedMs?: number;
  input: Input;
  label: string;
  startedAt: number;
}) {
  const progress = useProgress(startedAt, true, expectedMs);

  return (
    <div
      aria-busy
      aria-label={label}
      className="fb-media-card__frame fb-media-card__frame--pending"
      role="img"
      style={frameStyle(aspectOf(input))}
    >
      <span aria-hidden className="fb-media-card__status">
        {label}
      </span>
      {children}
      <span
        aria-label="Progress"
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={progress}
        className="fb-media-card__bar"
        role="progressbar"
      >
        <span className="fb-media-card__bar-fill" style={{ width: `${progress}%` }} />
      </span>
    </div>
  );
}

export function Failure({
  error,
  input,
  kind = 'image',
  retry = true,
  title,
}: {
  error?: string;
  input: Input;
  kind?: 'image' | 'video';
  retry?: boolean;
  title: string;
}) {
  const actions = use(ToolActionsContext);
  const ask = actions?.isReadonly || !retry ? undefined : actions?.ask;

  return (
    <div
      className="fb-media-card__frame fb-media-card__frame--failed"
      role="alert"
      style={frameStyle(aspectOf(input))}
    >
      <strong className="fb-media-card__failure">{title}</strong>
      {error ? <p className="fb-media-card__error">{error}</p> : null}
      {ask ? (
        <Button size="sm" variant="outline" onClick={() => ask(`Try generating that ${kind} again.`)}>
          Try again
        </Button>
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
  files: File[];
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
            <FileImage className="fb-media-card__thumb-image" file={file} />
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

export function Caption({
  file,
  kind = 'image',
  prompt,
}: {
  file?: File;
  kind?: 'image' | 'video';
  prompt?: string;
}) {
  const lookup = useLookup();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);

    return () => clearTimeout(timer);
  }, [copied]);

  if (!prompt && !file) return null;

  const copy = () => {
    if (!prompt) return;

    Promise.resolve()
      .then(() => navigator.clipboard.writeText(prompt))
      .then(
        () => setCopied(true),
        () => toast.error('Failed to copy prompt'),
      );
  };

  const download = () => {
    if (!file) return;

    fileBlob(lookup, file).then(
      (blob) => {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');

        link.href = url;
        link.download = file.filename;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 0);
      },
      () => toast.error(`Could not download ${kind}`),
    );
  };

  return (
    <div className="fb-media-card__caption">
      {prompt ? (
        <p className="fb-media-card__prompt" dir="auto">
          {prompt}
        </p>
      ) : null}
      {file ? (
        <div className="fb-media-card__actions">
          {prompt ? (
            <Button size="sm" variant="outline" onClick={copy}>
              {copied ? 'Copied' : 'Copy prompt'}
            </Button>
          ) : null}
          <Button size="sm" variant="outline" onClick={download}>
            Download
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function count(n: number, one: string, many: string): string {
  return n === 1 ? one : many.replace('#', String(n));
}

export function failureTitle(
  kind: 'Image' | 'Video',
  error: string | undefined,
  stopped: boolean,
): string {
  if (stopped) return `${kind} generation stopped`;

  return /timed?[\s-]?out|timeout/i.test(error ?? '')
    ? `${kind} generation timed out`
    : `${kind} generation failed`;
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
