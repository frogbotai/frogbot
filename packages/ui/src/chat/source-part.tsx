'use client';

import type { SourceDocumentUIPart, SourceUrlUIPart } from 'ai';
import { type MouseEvent, type ReactNode, useEffect, useId, useState } from 'react';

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

function isPlainClick(event: MouseEvent) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/** Why the agent's open of a source's record was held, and whether to announce it. */
export type SourceHeld = {
  reason: string;
  /** The open was answered in this browser, so the reason is news to the person. */
  announce: boolean;
};

/** Where a record links: its edit page by `sourceHref`, and the record panel on a plain click when there is one. */
export function useRecordLink(record: SourceRecord | undefined, label: string) {
  const provider = useChatProvider();
  const panel = useSidePanel();
  const href = record && provider?.sourceHref?.(record);
  const open =
    record && panel && provider?.recordPanel
      ? () => panel.open(recordEntry({ ...record, label }))
      : undefined;

  return {
    href,
    open,
    onClick: (event: MouseEvent) => {
      if (!open || !isPlainClick(event)) return;

      event.preventDefault();
      void open();
    },
  };
}

/**
 * One source chip. A record links to its edit page and, with a record panel, opens there. With
 * `held`, the agent's open of it was held: it reads "Open {title}", shows the reason beside it, and
 * announces it once when this browser answered the open.
 */
export function SourcePart({
  part,
  held,
}: {
  part: SourceDocumentUIPart | SourceUrlUIPart;
  held?: SourceHeld;
}) {
  const reasonId = useId();
  const record = part.type === 'source-document' ? sourceRecord(part) : undefined;
  const link = useRecordLink(record, part.title ?? '');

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

  const { href, open: openInPanel, onClick } = link;
  const label = (
    <>
      {held ? `Open ${part.title}` : part.title}
      {part.filename ? ` (${part.filename})` : ''}
    </>
  );

  const describedBy = held ? reasonId : undefined;
  const withReason = (chip: ReactNode) =>
    held ? (
      <span className="fb-source-part__held">
        {chip}
        <HeldReason id={reasonId} held={held} />
      </span>
    ) : (
      chip
    );

  if (href) {
    return withReason(
      <a
        aria-describedby={describedBy}
        data-part="source-document"
        href={href}
        className="fb-source-part fb-source-part--document fb-source-part--record"
        onClick={onClick}
      >
        {label}
      </a>,
    );
  }

  if (openInPanel) {
    return withReason(
      <button
        aria-describedby={describedBy}
        data-part="source-document"
        className="fb-source-part fb-source-part--document fb-source-part--record fb-slide-up-1"
        onClick={openInPanel}
        type="button"
      >
        {label}
      </button>,
    );
  }

  return (
    <span data-part="source-document" className="fb-source-part fb-source-part--document">
      {label}
    </span>
  );
}

function HeldReason({ id, held: { reason, announce } }: { id: string; held: SourceHeld }) {
  const [announced, setAnnounced] = useState('');

  useEffect(() => {
    if (announce) setAnnounced(reason);
  }, [announce, reason]);

  return (
    <>
      <span id={id} className="fb-source-part__reason">
        {reason}
      </span>
      <span role="status" aria-live="polite" className="fb-source-part__announce">
        {announced}
      </span>
    </>
  );
}
