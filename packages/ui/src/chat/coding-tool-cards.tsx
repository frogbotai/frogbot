'use client';

import { createElement, Fragment, type ReactNode, useLayoutEffect, useRef, useState } from 'react';

import { Button } from '../components/button.js';
import { commandFailure } from './command-failure.js';
import { toolCard, toolCardStatus } from './tool-card.js';
import { ToolError } from './tool-error.js';
import type { ToolPartValue } from './tool-registry.js';

const CONTEXT_LINES = 3;
const PREVIEW_LINES = 16;

type Fields = Record<string, unknown>;

const isRecord = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const fieldsOf = (value: unknown): Fields => (isRecord(value) ? value : {});

const text = (value: unknown) => (typeof value === 'string' ? value : undefined);

const running = (part: ToolPartValue) =>
  toolCardStatus(part) === 'running' && part.state !== 'approval-responded';

function failure(part: ToolPartValue): ReactNode {
  if (part.state === 'output-error') return <ToolError errorText={part.errorText} />;
  if (part.state === 'output-denied') return <Note alert>{part.approval.reason || 'Denied'}</Note>;

  return undefined;
}

function shown(...nodes: ReactNode[]): ReactNode {
  return nodes.some(Boolean) ? createElement(Fragment, null, ...nodes) : undefined;
}

function Note({ children, alert }: { children: string; alert?: boolean }) {
  return (
    <p className={`fb-coding-card__note${alert ? ' fb-coding-card__note--alert' : ''}`}>
      {children}
    </p>
  );
}

function describeBash(part: ToolPartValue) {
  const input = fieldsOf(part.input);
  const command = text(input.command) ?? '';
  const settings = [
    text(input.workdir),
    input.background === true ? 'Background' : '',
    input.timeout === 0 || (input.background === true && input.timeout === undefined)
      ? 'No timeout'
      : typeof input.timeout === 'number'
        ? `Timeout ${input.timeout} ms`
        : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const done = part.state === 'output-available';
  const output = done ? fieldsOf(part.output) : {};
  const shellId = text(output.shellId);
  const failed = commandFailure(part);
  const error = failure(part);
  const printed = text(output.output);
  const outputPath = text(output.outputPath);
  const firstLine = command.split('\n', 1)[0];

  return {
    icon: 'terminal' as const,
    defaultOpen: toolCardStatus(part) === 'awaiting',
    title:
      failed ??
      (shellId
        ? 'Started a background command'
        : running(part)
          ? 'Running a command'
          : done
            ? 'Ran a command'
            : 'Run a command'),
    subtitle: firstLine,
    body: shown(
      settings && <Note>{settings}</Note>,
      command !== '' && (
        <pre
          role="region"
          aria-label="Command and output"
          tabIndex={0}
          className="fb-coding-card__terminal"
          data-testid="bash-terminal"
        >
          <span className="fb-coding-card__prompt">$ </span>
          {command}
          {printed ? `\n${printed.replace(/\n$/, '')}` : ''}
        </pre>
      ),
      failed && <Note alert>{`Ended with ${failed}.`}</Note>,
      outputPath && <Note>{`Output cut. The full output is in ${outputPath}.`}</Note>,
      shellId && <Note>{`Running as shell ${shellId}.`}</Note>,
      error,
    ),
  };
}

type DiffLine = { kind: 'context' | 'removed' | 'added'; text: string };

const linesOf = (value: string) => (value === '' ? [] : value.replace(/\n$/, '').split('\n'));

function editLines(oldText: string, newText: string): DiffLine[] {
  const oldString = oldText.replace(/\r\n/g, '\n');
  const newString = newText.replace(/\r\n/g, '\n');
  const ends = (value: string) => value === '' || value.endsWith('\n');
  const both = ends(oldString) && ends(newString);
  const split = (value: string) => (value === '' ? [] : value.split('\n'));
  const removed = both ? linesOf(oldString) : split(oldString);
  const added = both ? linesOf(newString) : split(newString);
  let start = 0;

  while (start < removed.length && start < added.length && removed[start] === added[start]) {
    start += 1;
  }

  let end = 0;

  while (
    end < removed.length - start &&
    end < added.length - start &&
    removed[removed.length - 1 - end] === added[added.length - 1 - end]
  ) {
    end += 1;
  }

  const context = (lines: string[]) =>
    lines.map((line): DiffLine => ({ kind: 'context', text: line }));

  return [
    ...context(removed.slice(0, start)),
    ...removed
      .slice(start, removed.length - end)
      .map((line): DiffLine => ({ kind: 'removed', text: line })),
    ...added
      .slice(start, added.length - end)
      .map((line): DiffLine => ({ kind: 'added', text: line })),
    ...context(removed.slice(removed.length - end)),
  ];
}

const MARK: Record<DiffLine['kind'], string> = { context: ' ', removed: '-', added: '+' };

function Diff({ lines }: { lines: DiffLine[] }) {
  const [expanded, setExpanded] = useState(false);
  const box = useRef<HTMLPreElement>(null);
  const start = Math.max(0, lines.findIndex((line) => line.kind !== 'context') - CONTEXT_LINES);
  let last = lines.length - 1;

  while (last >= 0 && lines[last].kind === 'context') last -= 1;

  const end = last < 0 ? lines.length : Math.min(lines.length, last + CONTEXT_LINES + 1);
  const changed = lines.slice(start, end);
  const omitted = changed.length - PREVIEW_LINES;
  const preview =
    omitted > 0
      ? [
          ...changed.slice(0, PREVIEW_LINES / 2),
          { kind: 'more' as const, text: `… ${omitted} more ${omitted === 1 ? 'line' : 'lines'}` },
          ...changed.slice(-PREVIEW_LINES / 2),
        ]
      : changed;

  const compact = lines.length > PREVIEW_LINES;
  const visible = expanded || !compact ? lines : preview;

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;

    const row = el.children[expanded ? start : 0];

    el.scrollTop = row
      ? row.getBoundingClientRect().top - el.children[0].getBoundingClientRect().top
      : 0;
  }, [expanded, start]);

  return (
    <div className="fb-coding-card__review">
      {compact && (
        <Button
          type="button"
          className="fb-coding-card__toggle"
          variant="link"
          size="sm"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Show preview' : `Show all ${lines.length} lines`}
        </Button>
      )}
      <pre
        ref={box}
        role="region"
        aria-label="File preview"
        tabIndex={0}
        className="fb-coding-card__diff"
        data-testid="edit-diff"
      >
        {visible.map((line, index) => (
          <span key={index} className={`fb-coding-card__line fb-coding-card__line--${line.kind}`}>
            {line.kind === 'more' ? line.text + '\n' : `${MARK[line.kind]} ${line.text}\n`}
          </span>
        ))}
      </pre>
    </div>
  );
}

const baseName = (path: string) => path.replace(/\/+$/, '').split('/').pop() || path;

function counts(lines: DiffLine[]) {
  const added = lines.filter(({ kind }) => kind === 'added').length;
  const removed = lines.filter(({ kind }) => kind === 'removed').length;

  return [added ? `+${added}` : '', removed ? `−${removed}` : ''].filter(Boolean).join(' ');
}

function describeEdit(part: ToolPartValue) {
  const input = fieldsOf(part.input);
  const done = part.state === 'output-available';
  const output = done ? fieldsOf(part.output) : {};
  const path = text(output.path) ?? text(input.path) ?? '';
  const content = text(input.content);
  const writing = content !== undefined;
  const awaiting = toolCardStatus(part) === 'awaiting';
  const empty = content === '';
  const replacement = writing && output.created !== true;
  const lines = writing
    ? linesOf(content).map((line): DiffLine => ({
        kind: replacement ? 'context' : 'added',
        text: line,
      }))
    : editLines(text(input.oldString) ?? '', text(input.newString) ?? '');

  const name = path ? (awaiting ? path : baseName(path)) : 'a file';
  const replacements = typeof output.replacements === 'number' ? output.replacements : 1;
  const error = failure(part);
  const verbs = writing
    ? { running: 'Writing', done: output.created === true ? 'Created' : 'Wrote', not: 'Write' }
    : { running: 'Editing', done: 'Edited', not: 'Edit' };

  const verb = running(part) ? verbs.running : done ? verbs.done : verbs.not;
  const summary = replacement
    ? `${lines.length} ${lines.length === 1 ? 'line' : 'lines'}`
    : counts(lines);

  return {
    icon: 'pencil-edit' as const,
    defaultOpen: awaiting,
    title:
      awaiting && empty
        ? `Write empty file ${name}`
        : awaiting && input.replaceAll === true
          ? `Edit all matches in ${name}`
          : `${verb} ${name}`,
    subtitle: awaiting ? (
      !empty && summary ? (
        <span className="fb-coding-card__counts">{summary}</span>
      ) : undefined
    ) : (
      [path !== name ? path : '', summary, replacements > 1 ? `${replacements} replacements` : '']
        .filter(Boolean)
        .join(' · ')
    ),
    body: shown(
      awaiting && writing && (
        <Note alert={empty}>
          {empty
            ? 'This clears any existing contents.'
            : 'This replaces the entire file if it already exists.'}
        </Note>
      ),
      awaiting && !writing && input.replaceAll === true && (
        <Note>This changes every match in the file.</Note>
      ),
      lines.length > 0 && <Diff lines={lines} />,
      error,
    ),
  };
}

/**
 * The card for a `bash` call: the command, then its output as a terminal, and how it ended when it failed, timed out
 * or was killed. A cut output names the VM file holding all of it; a background command shows its shell id.
 */
export const BashToolRender = toolCard('bash', describeBash).render;

/**
 * The card for an `edit` or `write` call: the file, the lines added and removed, then the change as a diff. An edit
 * shows its `oldString` lines as removed and its `newString` lines as added, with the lines both share as context;
 * a write previews the replacement content. Expand a long preview to inspect every line.
 */
export const EditToolRender = toolCard('edit', describeEdit).render;
