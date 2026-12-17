'use client';

import type { OpenRecordOutput } from '@frogbotai/protocol';
import { useEffect, useRef } from 'react';

import { useSidePanel } from '../components/side-panel-host.js';
import { recordEntry } from './panel/entries.js';
import { useToolViews } from './panel/tool-views.js';
import { useChatProvider } from './provider.js';
import type { ToolPartValue, ToolRendererProps } from './tool-registry.js';

const NAMED_WAIT_MS = 3_000;

/** The tool whose calls the browser answers by opening a record in the side panel. */
export const OPEN_RECORD_TOOL = 'open_record';

function readCall(input: unknown): { collection: string; id: number | string } | undefined {
  if (!input || typeof input !== 'object') return undefined;

  const { collection, id } = input as Record<string, unknown>;

  return typeof collection === 'string' && (typeof id === 'string' || typeof id === 'number')
    ? { collection, id }
    : undefined;
}

/** The answer saved on an `open_record` call, once the browser gave one. */
export function openRecordAnswer(part: ToolPartValue): OpenRecordOutput | undefined {
  if (part.state !== 'output-available' || !part.output || typeof part.output !== 'object') {
    return undefined;
  }

  const answer = part.output as Partial<OpenRecordOutput>;

  return (answer.status === 'shown' ||
    answer.status === 'held' ||
    answer.status === 'unavailable') &&
    readCall(answer)
    ? (answer as OpenRecordOutput)
    : undefined;
}

/**
 * Answers the agent's `open_record` call: opens the record in the side panel, taking it from what
 * shows now unless unsaved edits hold it there, and tells the agent what the person sees. Only a
 * call this browser saw stream opens anything; one found on load answers `not-live`, so the turn
 * goes on. An answer that fails to send is sent again on a later render. It draws nothing: the
 * record's chip under the answer shows the outcome.
 */
export function OpenRecordToolRender({ addToolOutput, part }: ToolRendererProps) {
  const panel = useSidePanel();
  const views = useToolViews();
  const provider = useChatProvider();
  const latest = useRef(panel);
  const waiters = useRef(new Set<() => void>());
  const answered = useRef(false);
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
    if (views ? !views.claimAutoOpen(`${OPEN_RECORD_TOOL}:${toolCallId}`) : answered.current) {
      return;
    }

    answered.current = true;

    const reply = (rest: Omit<OpenRecordOutput, 'collection' | 'id'>) =>
      addToolOutput({ collection, id, ...rest });

    if (!views || !hasRecordPanel || !latest.current) {
      void reply({ status: 'unavailable', reason: 'no-panel' });

      return;
    }

    if (!views.streamed(toolCallId)) {
      void reply({ status: 'unavailable', reason: 'not-live' });

      return;
    }

    const key = recordEntry({ collection, id, label: String(id) }).id;
    const current = latest.current.entry;
    const entry = recordEntry({
      collection,
      id,
      label: current?.kind === 'record' && current.id === key ? current.label : String(id),
      ...(preview ? { view: 'preview' as const } : {}),
    });

    if (current?.id !== key) views.forgetFailedRecord(key);

    const loaded = () =>
      new Promise<'failed' | 'named'>((resolve) => {
        const done = (outcome: 'failed' | 'named') => {
          window.clearTimeout(timer);
          waiters.current.delete(check);
          unsubscribe();
          resolve(outcome);
        };

        const check = () => {
          const shownNow = latest.current?.entry;

          if (views.recordFailed(key)) done('failed');
          else if (shownNow?.id === key && shownNow.label !== String(id)) done('named');
        };

        const timer = window.setTimeout(() => done('named'), NAMED_WAIT_MS);
        const unsubscribe = views.subscribe(check);

        waiters.current.add(check);
        check();
      });

    void views
      .inOrder(async (): Promise<Omit<OpenRecordOutput, 'collection' | 'id'>> => {
        const opened = latest.current;

        if (!opened) return { status: 'unavailable', reason: 'no-panel' };

        const status = await opened.open(entry, { from: 'agent' });

        if (status === 'shown') {
          return (await loaded()) === 'failed'
            ? { status: 'unavailable', reason: 'unreadable' }
            : { status };
        }

        const showing = latest.current?.entry?.label.slice(0, 200);

        return { status, reason: 'unsaved-changes', ...(showing ? { showing } : {}) };
      })
      .catch(() => ({ status: 'unavailable' as const, reason: 'no-panel' as const }))
      .then(reply)
      .catch(() => views.releaseAutoOpen(`${OPEN_RECORD_TOOL}:${toolCallId}`));
  });

  return null;
}
