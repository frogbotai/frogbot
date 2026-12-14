'use client';

import type { SourceDocumentUIPart, SourceUrlUIPart } from 'ai';
import type { MouseEvent } from 'react';

import { useSidePanel } from '../components/side-panel-host.js';
import { recordEntry } from './panel/entries.js';
import { useChatProvider } from './provider.js';

/** The record a tool source points at, from its `providerMetadata.frogbot`. */
export type SourceRecord = { collection: string; id: number | string };

export function sourceRecord(part: SourceDocumentUIPart): SourceRecord | undefined {
  const record = part.providerMetadata?.frogbot;

  if (!record || typeof record !== 'object' || Array.isArray(record)) return undefined;

  const { collection, id } = record;

  if (typeof collection !== 'string' || (typeof id !== 'string' && typeof id !== 'number')) {
    return undefined;
  }

  return { collection, id };
}

/** Whether a tool saved the record a source points at and asks the chat to open it in the preview. */
export function opensInPreview(part: SourceDocumentUIPart): boolean {
  const record = part.providerMetadata?.frogbot;

  return Boolean(record && typeof record === 'object' && 'preview' in record && record.preview);
}

function isPlainClick(event: MouseEvent) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

export function SourcePart({ part }: { part: SourceDocumentUIPart | SourceUrlUIPart }) {
  const provider = useChatProvider();
  const panel = useSidePanel();
  const sourceHref = provider?.sourceHref;

  if (part.type === 'source-url') {
    return (
      <a
        data-part="source-url"
        href={part.url}
        target="_blank"
        rel="noreferrer"
        className="fb-source-part fb-source-part--url"
      >
        {part.title || part.url}
      </a>
    );
  }

  const record = sourceRecord(part);
  const href = record && sourceHref?.(record);
  const label = (
    <>
      {part.title}
      {part.filename ? ` (${part.filename})` : ''}
    </>
  );

  const openInPanel =
    record && panel && provider?.recordPanel
      ? () => panel.open(recordEntry({ ...record, label: part.title }))
      : undefined;

  if (href) {
    return (
      <a
        data-part="source-document"
        href={href}
        className="fb-source-part fb-source-part--document fb-source-part--record"
        onClick={(event) => {
          if (!openInPanel || !isPlainClick(event)) return;

          event.preventDefault();
          openInPanel();
        }}
      >
        {label}
      </a>
    );
  }

  if (openInPanel) {
    return (
      <button
        data-part="source-document"
        className="fb-source-part fb-source-part--document fb-source-part--record fb-slide-up-1"
        onClick={openInPanel}
        type="button"
      >
        {label}
      </button>
    );
  }

  return (
    <span data-part="source-document" className="fb-source-part fb-source-part--document">
      {label}
    </span>
  );
}
