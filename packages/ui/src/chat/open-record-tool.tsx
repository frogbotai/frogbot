'use client';

import { useEffect, useRef } from 'react';

import { useSidePanel } from '../components/side-panel-host.js';
import { recordEntry } from './panel/entries.js';
import { useToolViews } from './panel/tool-views.js';
import { useChatProvider } from './provider.js';
import type { ToolPartValue, ToolRendererProps } from './tool-registry.js';

const NAMED_WAIT_MS = 3_000;

/** The tool whose calls the browser answers by opening a record in the side panel. */
export const OPEN_RECORD_TOOL = 'open_record';

/** What the browser answers an `open_record` call with, as the agent reads it. */
export type OpenRecordAnswer = {
  status: 'shown' | 'held' | 'unavailable';
  collection: string;
  id: number | string;
  reason?: 'unsaved-changes' | 'not-live' | 'no-panel' | 'unreadable';
  /** The record the panel kept showing, when the call was held. */
  showing?: string;
};

function readCall(input: unknown): { collection: string; id: number | string } | undefined {
  if (!input || typeof input !== 'object') return undefined;

  const { collection, id } = input as Record<string, unknown>;

  return typeof collection === 'string' && (typeof id === 'string' || typeof id === 'number')
    ? { collection, id }
    : undefined;
}

/** The answer saved on an `open_record` call, once the browser gave one. */
export function openRecordAnswer(part: ToolPartValue): OpenRecordAnswer | undefined {
  if (part.state !== 'output-available' || !part.output || typeof part.output !== 'object') {
    return undefined;
  }

  const answer = part.output as Partial<OpenRecordAnswer>;

  return (answer.status === 'shown' ||
    answer.status === 'held' ||
    answer.status === 'unavailable') &&
    readCall(answer)
    ? (answer as OpenRecordAnswer)
    : undefined;
}

/**
 * Answers the agent's `open_record` call: opens the record in the side panel, taking it from what
 * shows now unless unsaved edits hold it there, and tells the agent what the person sees. Only a
 * call this browser saw stream opens anything; one found on load answers `not-live`, so the turn
 * goes on. It draws nothing: the record's chip under the answer shows the outcome.
 */
export function OpenRecordToolRender({ addToolOutput, part }: ToolRendererProps) {
  const panel = useSidePanel();
  const views = useToolViews();
  const provider = useChatProvider();
  const latest = useRef(panel);
  const waiters = useRef(new Set<() => void>());
  const shown = panel?.entry;

  latest.current = panel;

  useEffect(() => {
    for (const wake of waiters.current) wake();
  }, [shown]);

  const call = part.state === 'input-available' ? readCall(part.input) : undefined;
  const collection = call?.collection;
  const id = call?.id;
  const toolCallId = part.toolCallId;
  const hasRecordPanel = Boolean(provider?.recordPanel);
  const preview = call !== undefined && Boolean(provider?.recordPreview?.(call));

  useEffect(() => {
    if (collection === undefined || id === undefined || !addToolOutput) return;
    if (views && !views.claimAutoOpen(`${OPEN_RECORD_TOOL}:${toolCallId}`)) return;

    const reply = (rest: Omit<OpenRecordAnswer, 'collection' | 'id'>) =>
      addToolOutput({ collection, id, ...rest });

    if (!views || !hasRecordPanel || !latest.current) {
      void reply({ status: 'unavailable', reason: 'no-panel' });

      return;
    }

    if (!views.streamed(toolCallId)) {
      void reply({ status: 'unavailable', reason: 'not-live' });

      return;
    }

    const entry = recordEntry({
      collection,
      id,
      label: String(id),
      ...(preview ? { view: 'preview' as const } : {}),
    });

    const named = () =>
      new Promise<void>((resolve) => {
        const done = () => {
          window.clearTimeout(timer);
          waiters.current.delete(check);
          resolve();
        };

        const check = () => {
          const current = latest.current?.entry;

          if (current?.id === entry.id && current.label !== entry.label) done();
        };

        const timer = window.setTimeout(done, NAMED_WAIT_MS);

        waiters.current.add(check);
        check();
      });

    void views
      .inOrder(async () => {
        const opened = latest.current;
        const status = opened ? await opened.open(entry, { from: 'agent' }) : 'held';

        if (status === 'shown') await named();

        return { status, showing: latest.current?.entry?.label.slice(0, 200) };
      })
      .then(({ status, showing }) =>
        reply(
          status === 'shown'
            ? { status }
            : { status, reason: 'unsaved-changes', ...(showing ? { showing } : {}) },
        ),
      );
  }, [addToolOutput, collection, hasRecordPanel, id, preview, toolCallId, views]);

  return null;
}
