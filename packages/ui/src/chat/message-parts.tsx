'use client';

import type { ChatDetail } from '@frogbotai/protocol';
import { isToolUIPart, type UIMessage } from 'ai';
import { createContext, type ReactNode, use, useState } from 'react';

import ChevronDownIcon from '../icons/icons/ChevronDownIcon.js';
import type { DataPartValue } from './data-part.js';
import { MessagePart } from './message-part.js';
import { fallbackSummary, isSkippedPart, type PartRun, partRuns, runKey } from './part-runs.js';
import type { ToolPartValue } from './tool-registry.js';
import { LiveContext } from './use-paced-text.js';

/** How the chat folds a message's tool and thinking parts. Without it, every part shows. */
export type ChatDetailState = {
  level: ChatDetail;
  /** Run summaries from the server, by run key. */
  summaries: Readonly<Record<string, string>>;
  /** Whether a tool call renders as its own row, never folded. */
  ownRow: (part: ToolPartValue) => boolean;
  toolLabels?: Readonly<Record<string, string>>;
};

export const ChatDetailContext = createContext<ChatDetailState | undefined>(undefined);

const LIVE_STEPS = 2;

type Part = UIMessage['parts'][number];

export interface MessagePartsProps {
  parts: readonly Part[];
  /** Prefixes the parts' React keys, such as the message id. */
  id: string;
  role?: UIMessage['role'];
  /** Picks a custom renderer for a data part, such as for flag parts. */
  dataRenderer?: (part: Part) => ((part: DataPartValue) => ReactNode) | undefined;
}

type RunStep = { key: string; node: ReactNode };

function Run({
  bare,
  hidden,
  id,
  live,
  steps,
  summary,
  title,
}: {
  bare: boolean;
  hidden: boolean;
  id: string;
  live: boolean;
  steps: RunStep[];
  summary?: string;
  title: string;
}) {
  const [open, setOpen] = useState(false);
  const older = bare ? 0 : live ? Math.max(steps.length - LIVE_STEPS, 0) : steps.length;
  const earlier = older === 1 ? '1 earlier step' : `${older} earlier steps`;
  const label = live ? (open ? 'Hide earlier steps' : (summary ?? earlier)) : title;

  return (
    <div
      className="fb-part-run"
      hidden={hidden || undefined}
      data-part="run"
      data-live={live || undefined}
      data-open={open || undefined}
    >
      {older > 0 && (
        <button
          type="button"
          className="fb-part-run__toggle"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((value) => !value)}
        >
          <span className="fb-part-run__title" title={open && live ? undefined : label}>
            {label}
          </span>
          <ChevronDownIcon className="fb-part-run__chevron" aria-hidden />
        </button>
      )}
      <div id={id} className="fb-part-run__steps" hidden={!live && !open && !bare}>
        {steps.map(({ key, node }, index) => {
          const folded = !open && index < older;

          return (
            <div key={key} className="fb-part-run__step" hidden={folded} inert={folded}>
              {node}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * A message's parts at the chat's detail level. `normal` folds each run of tool and thinking parts
 * into one line that opens to the parts, and shows a lone thought as its own line; `focus` hides the runs (kept mounted) when the message has
 * answer text and folds them like `normal` when it has none; `verbose`, or no chat, shows every part. A run still
 * streaming shows its last two steps. Errors, approvals, denied calls and interactive cards always
 * show.
 */
export function MessageParts({ dataRenderer, id, parts, role }: MessagePartsProps) {
  const detail = use(ChatDetailContext);
  const live = use(LiveContext);

  const renderPart = (part: Part, index: number) => (
    <MessagePart key={`${id}-${index}`} part={part} role={role} renderData={dataRenderer?.(part)} />
  );

  if (!detail || detail.level === 'verbose' || role !== 'assistant') {
    return parts.map(renderPart);
  }

  const runs = partRuns({ parts, ownRow: detail.ownRow });
  const lastShown = parts.reduce((last, part, index) => (isSkippedPart(part) ? last : index), -1);
  const byStart = new Map(runs.map((run) => [run.start, run]));
  const inRun = (index: number) => runs.some(({ start, end }) => index >= start && index <= end);
  const hasAnswer = parts.some(
    (part, index) => !inRun(index) && !isSkippedPart(part) && !isToolUIPart(part),
  );

  const renderRun = (run: PartRun) => {
    const runLive = live && run.end === lastShown;

    const steps = parts
      .slice(run.start, run.end + 1)
      .map((part, offset) => ({ part, index: run.start + offset }))
      .filter(({ part }) => !isSkippedPart(part))
      .map(({ part, index }) => ({ key: `${id}-${index}`, node: renderPart(part, index) }));

    const key = runKey(run.calls);

    const title =
      run.calls.length === 0
        ? 'Thought'
        : ((key && detail.summaries[key]) ??
          fallbackSummary({ calls: run.calls, toolLabels: detail.toolLabels }));

    return (
      <Run
        key={`run-${run.start}`}
        bare={run.calls.length === 0 && steps.length === 1}
        hidden={!runLive && detail.level === 'focus' && hasAnswer}
        id={`${id}-run-${run.start}`}
        live={runLive}
        summary={key ? detail.summaries[key] : undefined}
        steps={steps}
        title={title}
      />
    );
  };

  const rendered: ReactNode[] = [];

  for (let index = 0; index < parts.length; index++) {
    const run = byStart.get(index);

    if (run) {
      rendered.push(renderRun(run));
      index = run.end;

      continue;
    }

    rendered.push(renderPart(parts[index], index));
  }

  return rendered;
}
