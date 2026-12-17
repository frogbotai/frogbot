'use client';

import type { SourceDocumentUIPart, SourceUrlUIPart, UIMessage } from 'ai';
import { getToolName, isToolUIPart } from 'ai';

import { linkedRecordKey, useLinkedRecordKeys } from './linked-records.js';
import type { MessagePartValue } from './message-part.js';
import { OPEN_RECORD_TOOL, openRecordAnswer } from './open-record-tool.js';
import { useToolViews } from './panel/tool-views.js';
import { type SourceHeld, SourcePart, sourceRecord } from './source-part.js';

type SourceUIPart = SourceDocumentUIPart | SourceUrlUIPart;

type SourceListPart = UIMessage['parts'][number] | MessagePartValue;

function isSourcePart(part: MessagePartValue): part is SourceUIPart {
  return part.type === 'source-url' || part.type === 'source-document';
}

function heldFor(
  part: SourceUIPart,
  held: ReadonlyMap<string, SourceHeld>,
): SourceHeld | undefined {
  const record = part.type === 'source-document' ? sourceRecord(part) : undefined;

  return record && held.get(linkedRecordKey(record));
}

function isLinked(part: SourceUIPart, linked: ReadonlySet<string>): boolean {
  if (part.type !== 'source-document' || linked.size === 0) return false;

  const record = sourceRecord(part);

  return record !== undefined && linked.has(linkedRecordKey(record));
}

function heldRecords(
  parts: readonly SourceListPart[],
  streamed: (toolCallId: string) => boolean,
): Map<string, SourceHeld> {
  const held = new Map<string, SourceHeld>();

  for (const candidate of parts) {
    const part = candidate as UIMessage['parts'][number];

    if (!isToolUIPart(part) || getToolName(part) !== OPEN_RECORD_TOOL) continue;

    const answer = openRecordAnswer(part);

    if (!answer) continue;

    const key = linkedRecordKey(answer);

    if (answer.status !== 'held') {
      held.delete(key);

      continue;
    }

    held.set(key, {
      reason: answer.showing
        ? `Not opened: you have unsaved changes on ${answer.showing}`
        : 'Not opened: you have unsaved changes',
      announce: streamed(part.toolCallId),
    });
  }

  return held;
}

/**
 * A message's sources as one list, for under its answer, leaving out a record the answer already
 * links to inside the same `LinkedRecords` unless its open was held, and listing a record once when several sources name
 * it, with the latest title. Renders nothing without sources. A record the agent's `open_record`
 * couldn't show over unsaved edits reads "Open {title}", with the reason beside it.
 */
export function SourceList({ parts }: { parts: readonly SourceListPart[] }) {
  const linked = useLinkedRecordKeys();
  const all = parts.filter(isSourcePart);
  const views = useToolViews();
  const held = heldRecords(parts, (toolCallId) => views?.streamed(toolCallId) ?? false);

  const sources = [...new Map(all.map((part) => [part.sourceId, part])).values()]
    .map((part) => ({ part, key: part.sourceId }))
    .filter(({ part }) => !isLinked(part, linked) || heldFor(part, held));

  if (sources.length === 0) return null;

  return (
    <ul data-part="sources" className="fb-source-list" aria-label="Sources">
      {sources.map(({ part, key }) => (
        <li key={key} className="fb-source-list__item">
          <SourcePart part={part} held={heldFor(part, held)} />
        </li>
      ))}
    </ul>
  );
}
