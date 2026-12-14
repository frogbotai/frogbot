'use client';

import type { SourceDocumentUIPart, SourceUrlUIPart, UIMessage } from 'ai';
import { use, useEffect } from 'react';

import { useSidePanel } from '../components/side-panel-host.js';
import { linkedRecordKey, useLinkedRecordKeys } from './linked-records.js';
import type { MessagePartValue } from './message-part.js';
import { recordEntry } from './panel/entries.js';
import { useToolViews } from './panel/tool-views.js';
import { useChatProvider } from './provider.js';
import { opensInPreview, SourcePart, sourceRecord } from './source-part.js';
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

function useOpenSaved(sources: readonly SourceUIPart[], id: string | undefined) {
  const live = use(LiveContext);
  const panel = useSidePanel();
  const views = useToolViews();
  const hasRecordPanel = Boolean(useChatProvider()?.recordPanel);

  const saved = sources.find(
    (part): part is SourceDocumentUIPart => part.type === 'source-document' && opensInPreview(part),
  );

  const record = saved && sourceRecord(saved);
  const claim = record && id !== undefined ? `record:${id}` : undefined;
  const label = saved?.title;
  const collection = record?.collection;
  const recordId = record?.id;
  const open = panel?.open;

  useEffect(() => {
    if (live && id !== undefined) views?.markStreamed(id);
  }, [id, live, views]);

  useEffect(() => {
    if (!claim || !id || !collection || recordId === undefined || !open || !hasRecordPanel) return;
    if (!views?.streamed(id) || !views.claimAutoOpen(claim)) return;

    open(recordEntry({ collection, id: recordId, label: label ?? String(recordId) }), {
      agent: true,
    });
  }, [claim, collection, hasRecordPanel, id, label, open, recordId, views]);
}

/**
 * A message's sources as one list, for under its answer, leaving out a record the answer already
 * links to inside the same `LinkedRecords`. Renders nothing without sources. While the reply
 * streams, a record a tool saved for the preview opens in the side panel, once per reply (`id`,
 * the message's) and only when the panel is closed.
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

  useOpenSaved(all, id);

  const sources = all
    .map((part, index) => ({ part, key: `${part.sourceId}-${index}` }))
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
