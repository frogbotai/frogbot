'use client';

import './MediaCard.css';

import { useSidePanel } from '@frogbotai/ui';
import { useConfig } from '@frogbotai/ui/admin';
import { fileEntry, recordEntry, useChatProvider } from '@frogbotai/ui/chat';
import {
  ToolActionsContext,
  ToolCard,
  ToolCardLineContext,
  toolCardStatus,
  type ToolRendererProps,
  useToolApprovalFooter,
} from '@frogbotai/ui/chat/tools';
import { type CSSProperties, use, useEffect, useState } from 'react';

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

function ratio(input: Input, file?: File): string {
  if (file?.width && file.height) return `${file.width} / ${file.height}`;

  const [width, height] = (input.aspectRatio ?? input.size?.replace('x', ':') ?? '1:1')
    .split(':')
    .map(Number);

  return width > 0 && height > 0 ? `${width} / ${height}` : '1 / 1';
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

function Thumb({ file, input }: { file: File; input: Input }) {
  const panel = useSidePanel();
  const provider = useChatProvider();
  const loaded = useFileURL(file);
  const asset = file.pointer && ASSET.exec(file.pointer)?.[1];
  const style = { aspectRatio: ratio(input, file) } as CSSProperties;

  const open =
    panel && asset
      ? () => panel.open(fileEntry({ id: asset, name: file.filename }))
      : panel && provider?.recordPanel
        ? () =>
            panel.open(recordEntry({ collection: file.collection, id: file.id, label: file.alt }))
        : undefined;

  if (loaded.failed) {
    return (
      <div className="fb-media-card__frame fb-media-card__frame--missing" style={style}>
        Image unavailable
      </div>
    );
  }

  const image = loaded.url ? (
    <img className="fb-media-card__image" src={loaded.url} alt={file.alt} />
  ) : null;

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

function Placeholder({ input }: { input: Input }) {
  return (
    <div
      aria-hidden
      className="fb-media-card__frame fb-media-card__frame--pending"
      style={{ aspectRatio: ratio(input) }}
    >
      <span className="fb-media-card__progress" />
    </div>
  );
}

function count(n: number, one: string, many: string): string {
  return n === 1 ? one : many.replace('#', String(n));
}

/**
 * The chat card for `generate_image`: a placeholder while the images are made, then the images
 * themselves with the prompt as secondary text. A click opens an image beside the chat.
 */
export function MediaCard({ part }: ToolRendererProps) {
  const actions = use(ToolActionsContext);
  const approval = useToolApprovalFooter(part);
  const line = use(ToolCardLineContext);
  const input = (part.input ?? {}) as Input;
  const status = toolCardStatus(part, actions?.aborted);
  const files = part.state === 'output-available' ? filesOf(part.output) : [];
  const wanted = Math.max(1, Math.min(input.n ?? 1, 4));

  const title =
    status === 'running'
      ? count(wanted, 'Creating image…', 'Creating # images…')
      : status === 'error'
        ? 'Image generation failed'
        : status === 'done'
          ? count(files.length, 'Generated image', 'Generated # images')
          : 'Generate image';

  const body =
    status === 'running' ? (
      <div className="fb-media-card__grid" data-count={wanted}>
        {Array.from({ length: wanted }, (_, index) => (
          <Placeholder key={index} input={input} />
        ))}
      </div>
    ) : files.length > 0 ? (
      <div className="fb-media-card__grid" data-count={files.length}>
        {files.map((file) => (
          <Thumb key={`${file.collection}/${file.id}`} file={file} input={input} />
        ))}
      </div>
    ) : null;

  const error = part.state === 'output-error' ? part.errorText : undefined;

  return (
    <ToolCard
      className="fb-media-card"
      data-part="tool"
      defaultOpen={!line}
      footer={error ? <p className="fb-media-card__error">{error}</p> : approval}
      icon="image"
      status={status}
      subtitle={input.prompt}
      title={title}
    >
      {body}
    </ToolCard>
  );
}
