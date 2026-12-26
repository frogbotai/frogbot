'use client';

import { createElement, Fragment, type ReactNode } from 'react';

import { toolCard, toolCardStatus } from './tool-card.js';
import { ToolError } from './tool-error.js';
import type { ToolPartValue } from './tool-registry.js';

const MAX_DIFF_LINES = 400;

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

function ending(output: Fields): string | undefined {
  if (output.timeout === true) return 'timed out';
  if (typeof output.signal === 'string') return `killed (${output.signal})`;
  if (typeof output.exit === 'number' && output.exit !== 0) return `exit ${output.exit}`;

  return undefined;
}

function describeBash(part: ToolPartValue) {
  const command = text(fieldsOf(part.input).command) ?? '';
  const done = part.state === 'output-available';
  const output = done ? fieldsOf(part.output) : {};
  const shellId = text(output.shellId);
  const failed = done && !shellId ? ending(output) : undefined;
  const error = failure(part);
  const printed = text(output.output);
  const outputPath = text(output.outputPath);
  const firstLine = command.split('\n', 1)[0];

  return {
    icon: 'terminal' as const,
    title: shellId
      ? 'Started a background command'
      : running(part)
        ? 'Running a command'
        : done
          ? 'Ran a command'
          : 'Run a command',
    subtitle: [firstLine, failed].filter(Boolean).join(' · '),
    body: shown(
      command !== '' && (
        <pre className="fb-coding-card__terminal" data-testid="bash-terminal">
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
  const shown = lines.slice(0, MAX_DIFF_LINES);
  const hidden = lines.length - shown.length;

  return (
    <pre className="fb-coding-card__diff" data-testid="edit-diff">
      {shown.map((line, index) => (
        <span key={index} className={`fb-coding-card__line fb-coding-card__line--${line.kind}`}>
          {`${MARK[line.kind]} ${line.text}\n`}
        </span>
      ))}
      {hidden > 0 && (
        <span className="fb-coding-card__line fb-coding-card__line--more">
          {`… ${hidden} more ${hidden === 1 ? 'line' : 'lines'}\n`}
        </span>
      )}
    </pre>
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
  const lines = writing
    ? linesOf(content).map((line): DiffLine => ({ kind: 'added', text: line }))
    : editLines(text(input.oldString) ?? '', text(input.newString) ?? '');

  const name = path ? baseName(path) : 'a file';
  const replacements = typeof output.replacements === 'number' ? output.replacements : 1;
  const error = failure(part);
  const verbs = writing
    ? { running: 'Writing', done: output.created === true ? 'Created' : 'Wrote', not: 'Write' }
    : { running: 'Editing', done: 'Edited', not: 'Edit' };

  const verb = running(part) ? verbs.running : done ? verbs.done : verbs.not;

  return {
    icon: 'pencil-edit' as const,
    title: `${verb} ${name}`,
    subtitle: [
      path !== name ? path : '',
      counts(lines),
      replacements > 1 ? `${replacements} replacements` : '',
    ]
      .filter(Boolean)
      .join(' · '),
    body: shown(lines.length > 0 && <Diff lines={lines} />, error),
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
 * a write shows the whole content as added.
 */
export const EditToolRender = toolCard('edit', describeEdit).render;
