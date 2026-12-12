'use client';

import { getToolName } from 'ai';
import { useLayoutEffect, useRef, useState } from 'react';

import { Markdown } from './markdown.js';
import { useToolActions } from './tool-actions.js';
import { ToolCard, type ToolCardStatus, toolCardStatus } from './tool-card.js';
import type { ToolPartValue, ToolRendererProps } from './tool-registry.js';

type SkillInput = { path?: unknown; skill?: unknown };

function text(value: unknown) {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

function skipped(output: unknown) {
  if (!output || typeof output !== 'object') return undefined;
  const { reason, skipped: value } = output as { reason?: unknown; skipped?: unknown };

  return value === true ? (text(reason) ?? 'Not run') : undefined;
}

function title(part: ToolPartValue, status: ToolCardStatus, ran: boolean) {
  const name = getToolName(part);

  if (name === 'load_skill') {
    return status === 'running'
      ? 'Loading skill'
      : status === 'done' && ran
        ? 'Loaded skill'
        : 'Load skill';
  }

  if (name === 'load_skill_resource') {
    const path = text(((part.input ?? {}) as SkillInput).path) ?? 'resource';

    return status === 'running'
      ? `Reading ${path}`
      : status === 'done' && ran
        ? `Read ${path}`
        : `Load ${path}`;
  }

  return name;
}

function errorMessage(errorText: string) {
  if (errorText.startsWith('internal: ')) return errorText.slice('internal: '.length);

  const coded = /^[a-z][\w.-]*: (.*)/.exec(errorText);

  return coded?.[1] ?? errorText;
}

function Preview({ children }: { children: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);

  useLayoutEffect(() => {
    const element = ref.current;

    if (!element || open) return;

    const measure = () => setCut(element.scrollHeight > element.clientHeight + 1);

    measure();

    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(measure);

    observer.observe(element);

    return () => observer.disconnect();
  }, [children, open]);

  return (
    <div className="fb-skill-tool__preview">
      <div
        className={`fb-skill-tool__text${open ? '' : ' fb-skill-tool__text--collapsed'}${cut && !open ? ' fb-skill-tool__text--cut' : ''}`}
        ref={ref}
      >
        <Markdown>{children}</Markdown>
      </div>
      {(cut || open) && (
        <button
          aria-expanded={open}
          className="fb-skill-tool__toggle fb-slide-right-1"
          onClick={() => setOpen(!open)}
          type="button"
        >
          {open ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  );
}

/** The card for the built-in `load_skill` and `load_skill_resource` tools. */
export function SkillToolRender({ part }: ToolRendererProps) {
  const status = toolCardStatus(part, useToolActions()?.aborted);
  const skill = text(((part.input ?? {}) as SkillInput).skill);
  const output = part.state === 'output-available' ? text(part.output) : undefined;
  const reason = part.state === 'output-available' ? skipped(part.output) : undefined;

  return (
    <ToolCard
      className="fb-skill-tool"
      data-part="tool"
      data-state={part.state}
      icon="book-open"
      status={status}
      title={title(part, status, reason === undefined)}
      subtitle={skill}
    >
      {part.state === 'output-error' ? (
        <p className="fb-skill-tool__error">{errorMessage(part.errorText)}</p>
      ) : reason ? (
        <p className="fb-skill-tool__note">{reason}</p>
      ) : output ? (
        <Preview>{output}</Preview>
      ) : null}
    </ToolCard>
  );
}
