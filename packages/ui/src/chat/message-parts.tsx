'use client';

import type { ChatDetail } from '@frogbotai/protocol';
import type { UIMessage } from 'ai';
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

function RunLine({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="fb-part-run" data-part="run" data-open={open || undefined}>
      <button
        type="button"
        className="fb-part-run__toggle"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="fb-part-run__title">{title}</span>
        <ChevronDownIcon className="fb-part-run__chevron" aria-hidden />
      </button>
      {open && <div className="fb-part-run__steps">{children}</div>}
    </div>
  );
}

function LiveRun({ steps }: { steps: ReactNode[] }) {
  const [open, setOpen] = useState(false);
  const older = Math.max(steps.length - LIVE_STEPS, 0);

  return (
    <div className="fb-part-run fb-part-run--live" data-part="run" data-live>
      {older > 0 && (
        <button
          type="button"
          className="fb-part-run__toggle fb-part-run__older"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <span className="fb-part-run__title">{older === 1 ? '1 step' : `${older} steps`}</span>
          <ChevronDownIcon className="fb-part-run__chevron" aria-hidden />
        </button>
      )}
      <div className="fb-part-run__steps">{open ? steps : steps.slice(older)}</div>
    </div>
  );
}

/**
 * A message's parts at the chat's detail level. `normal` folds each run of tool and thinking parts
 * into one line that opens to the parts; `focus` hides the runs; `verbose`, or no chat, shows every
 * part. A run still streaming shows its last two steps. Errors, approvals, denied calls and custom
 * cards always show.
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

  const renderRun = (run: PartRun) => {
    const members = parts
      .slice(run.start, run.end + 1)
      .map((part, offset) => ({ part, index: run.start + offset }))
      .filter(({ part }) => !isSkippedPart(part));

    const steps = members.map(({ part, index }) => renderPart(part, index));

    if (live && run.end === lastShown) return <LiveRun key={`run-${run.start}`} steps={steps} />;

    if (detail.level === 'focus') return null;

    const key = runKey(run.calls);

    const title =
      run.calls.length === 0
        ? 'Thought'
        : ((key && detail.summaries[key]) ??
          fallbackSummary({ calls: run.calls, toolLabels: detail.toolLabels }));

    return (
      <RunLine key={`run-${run.start}`} title={title}>
        {steps}
      </RunLine>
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
