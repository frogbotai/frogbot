'use client';

import { getToolName } from 'ai';
import { useEffect, useRef } from 'react';

import { Button } from '../../components/button.js';
import { type SidePanelEntry, useSidePanel } from '../../components/side-panel-host.js';
import type { IconName } from '../../icons/registry.js';
import { ToolCard, type ToolCardStatus, toolCardStatus } from '../tool-card.js';
import type { ToolPartValue, ToolRenderer, ToolRendererProps } from '../tool-registry.js';
import { useArtifact, useArtifacts } from './context.js';

/** The tools core gives an agent with artifact kinds. */
export const ARTIFACT_TOOL_SLUGS = [
  'artifact_create',
  'artifact_read',
  'artifact_write',
  'artifact_edit',
] as const;

type ArtifactInput = {
  id?: unknown;
  kind?: unknown;
  title?: unknown;
  content?: unknown;
};

type ArtifactOutput = {
  id?: unknown;
  kind?: unknown;
  title?: unknown;
  revision?: unknown;
  code?: unknown;
};

const VERBS: Record<string, [running: string, done: string, icon: IconName]> = {
  artifact_create: ['Creating', 'Created', 'file'],
  artifact_read: ['Reading', 'Read', 'eye'],
  artifact_write: ['Writing', 'Wrote', 'pencil'],
  artifact_edit: ['Editing', 'Edited', 'pencil'],
};

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function idOf(value: unknown): string | undefined {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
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
  const id = (output && !conflict ? idOf(output.id) : undefined) ?? idOf(input.id);
  const key = id ?? callKey;
  const watched = useRef<string | undefined>(undefined);
  const live = part.state === 'input-streaming' || part.state === 'input-available';
  const streams = name === 'artifact_create' || name === 'artifact_write';
  const changes = streams || name === 'artifact_edit';
  const label = text(input.title) ?? text(output?.title) ?? 'Artifact';
  const latest = useRef({ panel, label });

  useEffect(() => {
    latest.current = { panel, label };
  });

  useEffect(() => {
    if (!store || !changes) return;

    if (live) {
      const current = store.get(key);
      const content = streams && input.content !== undefined ? input.content : current.content;

      store.stream(key, { content, kind: text(input.kind), title: text(input.title) });

      if (watched.current === undefined) {
        watched.current = key;

        latest.current.panel?.open(artifactEntry({ id: key, label: latest.current.label }), {
          agent: true,
        });
      }

      return;
    }

    const streamed = watched.current;

    if (streamed === undefined) return;

    watched.current = undefined;

    const panelNow = latest.current.panel;
    const savedId = output && !conflict ? idOf(output.id) : undefined;
    const revision = typeof output?.revision === 'number' ? output.revision : undefined;

    if (streams && savedId && revision !== undefined && output) {
      store.settle(
        streamed,
        {
          id: savedId,
          kind: text(output.kind) ?? text(input.kind) ?? '',
          title: text(output.title) ?? null,
          revision,
        },
        input.content,
      );
    } else {
      store.refresh(streamed);
    }

    if (savedId && panelNow?.entry?.id === streamed && streamed !== savedId) {
      panelNow.open(artifactEntry({ id: savedId, label: latest.current.label }));
    }
  }, [
    changes,
    conflict,
    input.content,
    input.kind,
    input.title,
    key,
    live,
    output,
    store,
    streams,
  ]);

  return { id, key, label, name, conflict };
}

function title(name: string, status: ToolCardStatus, label: string): string {
  const [running, done] = VERBS[name] ?? ['Using', 'Used'];

  return `${status === 'running' ? running : done} ${label}`;
}

/**
 * The card for an artifact tool call: what the agent did to which artifact, with Open when the
 * panel shows something else. A create or write streams into the panel as it arrives, and opens
 * the panel only when it's closed.
 */
export function ArtifactToolCard({ part }: ToolRendererProps) {
  const panel = useSidePanel();
  const { id, key, label, name, conflict } = useArtifactCall(part);
  const state = useArtifact(key);
  const status = toolCardStatus(part);
  const shown = state.record?.title ?? label;
  const openable = id !== undefined || state.streaming;
  const isOpen = panel?.entry?.kind === 'artifact' && panel.entry.id === key;

  const subtitle = conflict
    ? 'The person edited it first; the agent will merge'
    : state.streaming && status === 'running'
      ? 'Agent editing'
      : status === 'error' && part.state === 'output-error'
        ? part.errorText
        : undefined;

  return (
    <ToolCard
      data-part="tool"
      data-artifact-call={name}
      icon={VERBS[name]?.[2] ?? 'file'}
      status={status}
      title={title(name, status, shown)}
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
    />
  );
}

/** Renderers that draw every artifact tool call with `ArtifactToolCard`. */
export const artifactToolRenderers: readonly ToolRenderer[] = ARTIFACT_TOOL_SLUGS.map((kind) => ({
  kind,
  render: ArtifactToolCard,
}));
