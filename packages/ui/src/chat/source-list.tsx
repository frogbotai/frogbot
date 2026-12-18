'use client';

import type { SourceDocumentUIPart, SourceUrlUIPart, UIMessage } from 'ai';
import { use, useEffect } from 'react';

import { useSidePanel } from '../components/side-panel-host.js';
import { linkedRecordKey, useLinkedRecordKeys } from './linked-records.js';
import type { MessagePartValue } from './message-part.js';
import { recordEntry } from './panel/entries.js';
import { useToolViews } from './panel/tool-views.js';
import { useChatProvider } from './provider.js';
import { isOpenSource, SourcePart, sourceRecord } from './source-part.js';
import { LiveContext } from './use-paced-text.js';

type SourceUIPart = SourceDocumentUIPart | SourceUrlUIPart;

function isSourcePart(part: MessagePartValue): part is SourceUIPart {
  return part.type === 'source-url' || part.type === 'source-document';
}

function isLinked(part: SourceUIPart, linked: ReadonlySet<string>): boolean {
  if (part.type !== 'source-document' || linked.size === 0) return false;

  const record = sourceRecord(part);

  return record !== undefined && linked.has(linkedRecordKey(record));
}

function useOpenRecord(sources: readonly SourceUIPart[], id: string | undefined) {
  const live = use(LiveContext);
  const panel = useSidePanel();
  const views = useToolViews();
  const provider = useChatProvider();
  const hasRecordPanel = Boolean(provider?.recordPanel);
  const previews = provider?.recordPreview;

  const opened = sources.find(
    (part): part is SourceDocumentUIPart =>
      part.type === 'source-document' && isOpenSource(part) && sourceRecord(part) !== undefined,
  );

  const record = opened && sourceRecord(opened);
  const claim = record && id !== undefined ? `record:${id}` : undefined;
  const label = opened?.title;
  const preview = record !== undefined && Boolean(previews?.(record));
  const collection = record?.collection;
  const recordId = record?.id;
  const open = panel?.open;

  useEffect(() => {
    if (live && id !== undefined) views?.markStreamed(id);
  }, [id, live, views]);

  useEffect(() => {
    if (!claim || !id || !collection || recordId === undefined || !open || !hasRecordPanel) return;
    if (!views?.streamed(id) || !views.claimAutoOpen(claim)) return;

    void open(
      recordEntry({
        collection,
        id: recordId,
        label: label ?? String(recordId),
        ...(preview ? { view: 'preview' as const } : {}),
      }),
      { agent: true },
    );
  }, [claim, collection, hasRecordPanel, id, label, open, preview, recordId, views]);
}

/**
 * A message's sources as one list, for under its answer, leaving out a record the answer already
 * links to inside the same `LinkedRecords`, and listing a record once when several sources name
 * it, with the latest title. Renders nothing without sources. While the reply streams, a record the
 * agent opens with `open_record` shows in the side panel, in Live Preview when `ChatProvider`'s
 * `recordPreview` says it has one: once per reply (`id`, the message's) and only when the panel is closed.
 */
export function SourceList({
  id,
  parts,
}: {
  id?: string;
  parts: readonly (UIMessage['parts'][number] | MessagePartValue)[];
}) {
  const linked = useLinkedRecordKeys();
  const all = parts.filter(isSourcePart);

  useOpenRecord(all, id);

  const sources = [...new Map(all.map((part) => [part.sourceId, part])).values()]
    .map((part) => ({ part, key: part.sourceId }))
    .filter(({ part }) => !isLinked(part, linked));

  if (sources.length === 0) return null;

  return (
    <ul data-part="sources" className="fb-source-list" aria-label="Sources">
      {sources.map(({ part, key }) => (
        <li key={key} className="fb-source-list__item">
          <SourcePart part={part} />
        </li>
      ))}
    </ul>
  );
}
