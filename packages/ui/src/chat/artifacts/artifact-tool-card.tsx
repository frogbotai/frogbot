'use client';

import { getToolName } from 'ai';
import { useEffect, useRef, useState } from 'react';

import { Button } from '../../components/button.js';
import { type SidePanelEntry, useSidePanel } from '../../components/side-panel-host.js';
import type { IconName } from '../../icons/registry.js';
import { ToolCard, type ToolCardStatus, toolCardStatus } from '../tool-card.js';
import type { ToolPartValue, ToolRenderer, ToolRendererProps } from '../tool-registry.js';
import { useArtifact, useArtifacts } from './context.js';

/** The tools core gives an agent with artifact kinds. */
export const ARTIFACT_TOOL_SLUGS = [
  'artifact_create',
  'artifact_list',
  'artifact_read',
  'artifact_write',
  'artifact_edit',
] as const;

type ArtifactInput = {
  id?: unknown;
  kind?: unknown;
  title?: unknown;
  content?: unknown;
  find?: unknown;
  replace?: unknown;
};

type ArtifactOutput = {
  id?: unknown;
  kind?: unknown;
  title?: unknown;
  revision?: unknown;
  code?: unknown;
};

type Verbs = [running: string, done: string, refused: string, icon: IconName];

const VERBS: Record<string, Verbs> = {
  artifact_create: ['Creating', 'Created', "Couldn't create", 'file'],
  artifact_list: ['Listing', 'Listed', "Couldn't list", 'list'],
  artifact_read: ['Reading', 'Read', "Couldn't read", 'eye'],
  artifact_write: ['Writing', 'Wrote', "Couldn't write", 'pencil'],
  artifact_edit: ['Editing', 'Edited', "Couldn't edit", 'pencil'],
};

const KIND_TOOL_VERBS: Verbs = ['Updating', 'Updated', "Couldn't update", 'pencil'];

const CORE_TOOLS: readonly string[] = ARTIFACT_TOOL_SLUGS;

const DIFF_LIMIT = 280;

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function idOf(value: unknown): string | undefined {
  if (typeof value === 'number') return String(value);

  if (typeof value !== 'string') return undefined;

  return value.startsWith('artifact:') ? value.slice('artifact:'.length) || undefined : value;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

function settledId(state: ToolPartValue['state'], input: ArtifactInput): string | undefined {
  return state !== 'input-streaming' || Object.keys(input).at(-1) !== 'id'
    ? idOf(input.id)
    : undefined;
}

/** The panel entry for an artifact. */
export function artifactEntry({ id, label }: { id: string; label: string }): SidePanelEntry {
  return id.startsWith('call:')
    ? { id, kind: 'artifact', label, data: { streaming: true } }
    : { id, kind: 'artifact', label };
}

function useArtifactCall(part: ToolPartValue) {
  const name = getToolName(part);
  const panel = useSidePanel();
  const store = useArtifacts()?.store;
  const input = record(part.input) as ArtifactInput;
  const output =
    part.state === 'output-available' ? (record(part.output) as ArtifactOutput) : undefined;

  const conflict = output?.code === 'version_conflict';
  const callKey = `call:${part.toolCallId}`;
  const inputId = settledId(part.state, input);
  const id = (output && !conflict ? idOf(output.id) : undefined) ?? inputId;
  const key = id ?? callKey;
  const watched = useRef<string[]>([]);
  const live = part.state === 'input-streaming' || part.state === 'input-available';
  const streams = name === 'artifact_create' || name === 'artifact_write';
  const changes = streams || name === 'artifact_edit' || !CORE_TOOLS.includes(name);
  const label =
    text(input.title) ??
    text(output?.title) ??
    (name === 'artifact_list' ? 'artifacts' : 'Artifact');

  const latest = useRef({ panel, label });

  useEffect(() => {
    latest.current = { panel, label };
  });

  useEffect(
    () => () => {
      const keys = watched.current;

      watched.current = [];
      keys.forEach((streamedKey) => store?.refresh(streamedKey));
    },
    [store],
  );

  const seenRevision =
    output && !conflict && typeof output.revision === 'number' ? output.revision : undefined;

  const seenId = output && !conflict ? idOf(output.id) : undefined;

  useEffect(() => {
    if (!store || !changes || live || !seenId || seenRevision === undefined) return;

    const known = store.get(seenId).record;

    if (known && !store.get(seenId).streaming && known.revision < seenRevision) {
      store.refresh(seenId);
    }
  }, [changes, live, seenId, seenRevision, store]);

  useEffect(() => {
    if (!store || !changes) return;

    if (live) {
      const current = store.get(key);
      const content = streams && input.content !== undefined ? input.content : current.content;

      store.stream(key, { content, kind: text(input.kind), title: text(input.title) });

      const panelNow = latest.current.panel;
      const entry = artifactEntry({ id: key, label: latest.current.label });

      if (watched.current.length === 0) {
        panelNow?.open(entry, { agent: true });
      } else if (
        !watched.current.includes(key) &&
        watched.current.includes(panelNow?.entry?.id ?? '')
      ) {
        panelNow?.open(entry, { replace: true });
      }

      if (!watched.current.includes(key)) watched.current.push(key);

      return;
    }

    const streamed = watched.current;

    if (streamed.length === 0) return;

    watched.current = [];

    const panelNow = latest.current.panel;
    const savedId = output && !conflict ? idOf(output.id) : undefined;
    const revision = typeof output?.revision === 'number' ? output.revision : undefined;

    if (streams && savedId && revision !== undefined && output) {
      const write = {
        id: savedId,
        kind: text(output.kind) ?? text(input.kind) ?? '',
        title: text(output.title) ?? null,
        revision,
      };

      streamed.forEach((streamedKey) => store.settle(streamedKey, write, input.content));
    } else {
      streamed.forEach((streamedKey) => store.refresh(streamedKey));
    }

    const finalId = savedId ?? inputId;
    const shown = panelNow?.entry?.id;

    if (finalId && shown && shown !== finalId && streamed.includes(shown)) {
      panelNow.open(artifactEntry({ id: finalId, label: latest.current.label }));
    }
  }, [
    changes,
    conflict,
    input.content,
    inputId,
    input.kind,
    input.title,
    key,
    live,
    output,
    store,
    streams,
  ]);

  return { id, input, key, label, name, conflict };
}

function title(name: string, status: ToolCardStatus, label: string, refused: boolean): string {
  const [running, done, couldNot] = VERBS[name] ?? KIND_TOOL_VERBS;

  return `${refused ? couldNot : status === 'running' ? running : done} ${label}`;
}

function cut(value: string): string {
  return value.length > DIFF_LIMIT ? `${value.slice(0, DIFF_LIMIT)}…` : value;
}

/**
 * The card for an artifact tool call: what the agent did to which artifact, with Open when the
 * panel shows something else. A create or write streams into the panel as it arrives, and opens
 * the panel only when it's closed.
 */
export function ArtifactToolCard({ part }: ToolRendererProps) {
  const panel = useSidePanel();
  const { id, input, key, label, name, conflict } = useArtifactCall(part);
  const state = useArtifact(key);
  const callStatus = toolCardStatus(part);
  const [streamedHere, setStreamedHere] = useState(false);
  const [stoppedOnce, setStoppedOnce] = useState(false);

  if (callStatus === 'running' && state.streaming && !streamedHere) setStreamedHere(true);

  if (callStatus === 'running' && streamedHere && !state.streaming && !stoppedOnce) {
    setStoppedOnce(true);
  }

  const stopped = callStatus === 'running' && stoppedOnce;
  const status: ToolCardStatus = stopped ? 'error' : callStatus;
  const shown = state.record?.title ?? label;
  const openable = id !== undefined || state.streaming;
  const isOpen = panel?.entry?.kind === 'artifact' && panel.entry.id === key;
  const find = name === 'artifact_edit' ? text(input.find) : undefined;
  const replace = typeof input.replace === 'string' ? input.replace : undefined;

  const subtitle = conflict
    ? 'The person edited it first; the agent will merge'
    : stopped
      ? 'Stopped before it finished, so nothing was saved'
      : state.streaming && status === 'running'
        ? 'Agent editing'
        : status === 'error' && part.state === 'output-error'
          ? part.errorText
          : undefined;

  return (
    <ToolCard
      data-part="tool"
      data-artifact-call={name}
      icon={(VERBS[name] ?? KIND_TOOL_VERBS)[3]}
      status={status}
      title={title(name, status, shown, conflict)}
      subtitle={subtitle}
      footer={
        openable && panel && !isOpen ? (
          <Button
            onClick={() => panel.open(artifactEntry({ id: key, label: shown }))}
            size="sm"
            type="button"
            variant="outline"
          >
            Open
          </Button>
        ) : undefined
      }
    >
      {find !== undefined && replace !== undefined && status === 'done' && !conflict ? (
        <p className="fb-artifact-tool-card__diff">
          <del>{cut(find)}</del> <ins>{cut(replace)}</ins>
        </p>
      ) : null}
    </ToolCard>
  );
}

/** Renderers that draw every artifact tool call with `ArtifactToolCard`. */
export const artifactToolRenderers: readonly ToolRenderer[] = ARTIFACT_TOOL_SLUGS.map((kind) => ({
  kind,
  render: ArtifactToolCard,
}));
