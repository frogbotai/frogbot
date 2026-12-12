import type { SourceDocumentUIPart, SourceUrlUIPart, UIMessage } from 'ai';

import { linkedRecordKey, useLinkedRecordKeys } from './linked-records.js';
import type { MessagePartValue } from './message-part.js';
import { SourcePart, sourceRecord } from './source-part.js';

type SourceUIPart = SourceDocumentUIPart | SourceUrlUIPart;

function isSourcePart(part: MessagePartValue): part is SourceUIPart {
  return part.type === 'source-url' || part.type === 'source-document';
}

function isLinked(part: SourceUIPart, linked: ReadonlySet<string>): boolean {
  if (part.type !== 'source-document' || linked.size === 0) return false;

  const record = sourceRecord(part);

  return record !== undefined && linked.has(linkedRecordKey(record));
}

/**
 * A message's sources as one list, for under its answer, leaving out a record the answer already
 * links to inside the same `LinkedRecords`. Renders nothing without sources.
 */
export function SourceList({
  parts,
}: {
  parts: readonly (UIMessage['parts'][number] | MessagePartValue)[];
}) {
  const linked = useLinkedRecordKeys();
  const sources = parts
    .filter(isSourcePart)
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
