'use client';

import './MediaCard.css';

import { Button, useSidePanel } from '@frogbotai/ui';
import { useConfig } from '@frogbotai/ui/admin';
import { fileEntry, recordEntry, useChatProvider } from '@frogbotai/ui/chat';
import {
  ToolActionsContext,
  ToolCard,
  ToolCardLineContext,
  toolCardStatus,
  type ToolPartValue,
  type ToolRendererProps,
  useToolApprovalFooter,
} from '@frogbotai/ui/chat/tools';
import { type CSSProperties, type KeyboardEvent, use, useEffect, useRef, useState } from 'react';

import { useProgress } from './progress.js';

type File = {
  id: number | string;
  collection: string;
  pointer?: string;
  filename: string;
  alt: string;
  width?: number;
  height?: number;
};

type Input = { prompt?: string; n?: number; size?: string; aspectRatio?: string };

const ASSET = /^asset:(.+)$/;
const MAX_LOAD_RETRIES = 2;
const percent = new Intl.NumberFormat(undefined, { style: 'percent' });

function isFile(value: unknown): value is File {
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

function aspectOf(input: Input, file?: File): number {
  if (file?.width && file.height) return file.width / file.height;

  const [width, height] = (input.aspectRatio ?? input.size?.replace('x', ':') ?? '1:1')
    .split(':')
    .map(Number);

  return width > 0 && height > 0 ? width / height : 1;
}

function frameStyle(aspect: number): CSSProperties {
  const maxWidth = aspect < 1.01 ? '25rem' : aspect <= 2 ? '30rem' : '100%';

  return { aspectRatio: String(aspect), maxWidth };
}

type Loaded = { key: string; url?: string; failed?: boolean };

function useFileURL(file: File): Loaded {
  const { config } = useConfig();
  const key = `${file.collection}/${file.id}`;
  const [loaded, setLoaded] = useState<Loaded>({ key });

  useEffect(() => {
    const controller = new AbortController();
    const path = `${config.serverURL}${config.routes.api}/${encodeURIComponent(file.collection)}/${encodeURIComponent(String(file.id))}?depth=0`;

    fetch(path, { credentials: 'include', signal: controller.signal })
      .then(async (response) => {
        const doc = response.ok ? ((await response.json()) as { url?: unknown }) : undefined;

        setLoaded(typeof doc?.url === 'string' ? { key, url: doc.url } : { key, failed: true });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoaded({ key, failed: true });
      });

    return () => controller.abort();
  }, [config.routes.api, config.serverURL, file.collection, file.id, key]);

  return loaded.key === key ? loaded : { key };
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

function useOpen(file: File | undefined): (() => void) | undefined {
  const panel = useSidePanel();
  const provider = useChatProvider();

  if (!file || !panel) return undefined;

  const asset = file.pointer && ASSET.exec(file.pointer)?.[1];

  if (asset) return () => panel.open(fileEntry({ id: asset, name: file.filename }));

  return provider?.recordPanel
    ? () => panel.open(recordEntry({ collection: file.collection, id: file.id, label: file.alt }))
    : undefined;
}

function Shown({ file, input }: { file: File; input: Input }) {
  const open = useOpen(file);
  const style = frameStyle(aspectOf(input, file));
  const image = <FileImage className="fb-media-card__image" file={file} />;

  return open ? (
    <button
      aria-label={`Open ${file.alt || file.filename} beside the chat`}
      className="fb-media-card__frame fb-media-card__frame--button fb-slide-none"
      style={style}
      type="button"
      onClick={open}
    >
      {image}
    </button>
  ) : (
    <div className="fb-media-card__frame" style={style}>
      {image}
    </div>
  );
}

function Placeholder({ input, startedAt }: { input: Input; startedAt: number }) {
  const progress = useProgress(startedAt, true);

  return (
    <div
      aria-busy
      aria-label="Generating image..."
      className="fb-media-card__frame fb-media-card__frame--pending"
      role="img"
      style={frameStyle(aspectOf(input))}
    >
      <span className="fb-media-card__pill">{percent.format(progress / 100)}</span>
    </div>
  );
}

const RAIL_KEYS: Record<string, (index: number, count: number) => number> = {
  ArrowDown: (index, count) => Math.min(count - 1, index + 1),
  ArrowUp: (index) => Math.max(0, index - 1),
  Home: () => 0,
  End: (_, count) => count - 1,
};

function Gallery({ files, input }: { files: File[]; input: Input }) {
  const [selected, setSelected] = useState(0);
  const rail = useRef<HTMLDivElement>(null);
  const current = files[Math.min(selected, files.length - 1)];

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const move = RAIL_KEYS[event.key];
    if (!move || files.length === 0) return;

    event.preventDefault();
    const next = move(selected, files.length);

    setSelected(next);
    rail.current?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
  };

  return (
    <div className="fb-media-card__gallery">
      <div className="fb-media-card__main">
        {current ? (
          <Shown key={`${current.collection}/${current.id}`} file={current} input={input} />
        ) : null}
      </div>
      <div ref={rail} aria-label="Generated images" className="fb-media-card__rail" role="group">
        {files.map((file, index) => (
          <button
            key={`${file.collection}/${file.id}`}
            aria-label={`Show generated image ${index + 1}`}
            aria-pressed={file === current}
            className="fb-media-card__thumb fb-slide-none"
            tabIndex={file === current ? 0 : -1}
            type="button"
            onClick={() => setSelected(index)}
            onKeyDown={onKeyDown}
          >
            <FileImage className="fb-media-card__thumb-image" file={file} />
          </button>
        ))}
      </div>
    </div>
  );
}

function count(n: number, one: string, many: string): string {
  return n === 1 ? one : many.replace('#', String(n));
}

function failureTitle(part: ToolPartValue, stopped: boolean): string {
  if (stopped) return 'Image generation stopped';

  const error = part.state === 'output-error' ? part.errorText : '';

  return /timed?[\s-]?out|timeout/i.test(error ?? '')
    ? 'Image generation timed out'
    : 'Image generation failed';
}

/**
 * The chat card for `generate_image`: a placeholder with progress while the images are made, then
 * the images themselves with the prompt as secondary text. A click opens an image beside the chat.
 */
export function MediaCard({ part }: ToolRendererProps) {
  const actions = use(ToolActionsContext);
  const approval = useToolApprovalFooter(part);
  const line = use(ToolCardLineContext);
  const [startedAt] = useState(() => Date.now());
  const input = (part.input ?? {}) as Input;
  const status = toolCardStatus(part, actions?.aborted);
  const files = part.state === 'output-available' ? filesOf(part.output) : [];
  const wanted = Math.max(1, Math.min(input.n ?? 1, 4));
  const failed = status === 'error' || status === 'stopped';

  const title =
    status === 'running'
      ? count(wanted, 'Creating image…', 'Creating # images…')
      : failed
        ? failureTitle(part, status === 'stopped')
        : status === 'done'
          ? count(files.length, 'Generated image', 'Generated # images')
          : 'Generate image';

  const body =
    status === 'running' ? (
      wanted === 1 ? (
        <Placeholder input={input} startedAt={startedAt} />
      ) : (
        <div className="fb-media-card__gallery">
          <div className="fb-media-card__main">
            <Placeholder input={input} startedAt={startedAt} />
          </div>
          <div aria-hidden className="fb-media-card__rail">
            {Array.from({ length: wanted }, (_, index) => (
              <span key={index} className="fb-media-card__thumb fb-media-card__thumb--pending" />
            ))}
          </div>
        </div>
      )
    ) : files.length === 1 ? (
      <Shown file={files[0]} input={input} />
    ) : files.length > 1 ? (
      <Gallery files={files} input={input} />
    ) : null;

  const error = part.state === 'output-error' ? part.errorText : undefined;
  const ask = actions?.isReadonly ? undefined : actions?.ask;

  const footer =
    failed && (error || ask) ? (
      <div className="fb-media-card__failure">
        {error ? <p className="fb-media-card__error">{error}</p> : null}
        {ask ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => ask('Try generating that image again.')}
          >
            Try again
          </Button>
        ) : null}
      </div>
    ) : failed ? undefined : (
      approval
    );

  return (
    <ToolCard
      className="fb-media-card"
      data-part="tool"
      defaultOpen={!line}
      footer={footer}
      icon="image"
      status={status}
      subtitle={input.prompt}
      title={title}
    >
      {body}
    </ToolCard>
  );
}
