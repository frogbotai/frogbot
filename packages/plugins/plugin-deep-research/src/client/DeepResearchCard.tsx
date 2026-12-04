'use client';

import './DeepResearchCard.css';

import { Button } from '@frogbotai/ui';
import { useConfig } from '@frogbotai/ui/admin';
import { Markdown } from '@frogbotai/ui/chat';
import { ToolCard, type ToolCardStatus, type ToolRendererProps } from '@frogbotai/ui/chat/tools';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

type Started = { runId: string; title: string; filesCollection?: string };

type Run = {
  title: string;
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  topics?: unknown;
  sources?: number | null;
  failedSearches?: number | null;
  error?: string | null;
  markdown?: string | null;
  report?: { id: number | string } | number | string | null;
};

const POLL_MS = 3000;
const MAX_POLL_MS = 60_000;

const ENDED = new Set(['done', 'failed', 'cancelled']);

function started(output: unknown): Started | undefined {
  const value = output as Partial<Started> | undefined;

  return typeof value?.runId === 'string' && typeof value.title === 'string'
    ? (value as Started)
    : undefined;
}

function reportID(run: Run | undefined): number | string | undefined {
  const report = run?.report;

  return report && typeof report === 'object' ? report.id : (report ?? undefined);
}

type Store = { run?: Run; listeners: Set<() => void> };

const stores = new Map<string, Store>();

function store(runId: string): Store {
  const found = stores.get(runId);
  if (found) return found;
  const created: Store = { listeners: new Set() };
  stores.set(runId, created);

  return created;
}

function subscribe(runId: string, listener: () => void) {
  const entry = store(runId);
  entry.listeners.add(listener);

  return () => {
    entry.listeners.delete(listener);
    if (entry.listeners.size === 0) stores.delete(runId);
  };
}

function share(runId: string, update: (current: Run | undefined) => Run | undefined) {
  const entry = store(runId);
  const next = update(entry.run);
  if (!next) return;
  entry.run = next;

  for (const listener of entry.listeners) listener();
}

function useRun(runId: string | undefined): {
  run?: Run;
  failed?: string;
  saving: boolean;
  stop: () => Promise<void>;
  save: () => Promise<void>;
} {
  const { config } = useConfig();
  const id = runId ?? '';
  const run = useSyncExternalStore(
    useCallback((listener: () => void) => subscribe(id, listener), [id]),
    () => stores.get(id)?.run,
  );

  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string>();
  const [ended, setEnded] = useState(false);
  const finished = ended || (run !== undefined && ENDED.has(run.status));
  const base = `${config.serverURL}${config.routes.api}/deep-research-runs/${encodeURIComponent(runId ?? '')}`;

  useEffect(() => {
    if (!runId || finished) return;
    let stopped = false;
    let delay = POLL_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const response = await fetch(`${base}?depth=1`, { credentials: 'include' });

        if (response.status === 404 || response.status === 401 || response.status === 403) {
          if (stopped) return;

          setFailed(
            response.status === 404 ? 'This run is gone.' : 'Sign in again to see this run.',
          );

          setEnded(true);

          return;
        }

        if (!response.ok) throw new Error(`Error ${response.status}`);

        const next = (await response.json()) as Run;
        if (stopped) return;
        share(id, () => next);
        setFailed(undefined);
        delay = POLL_MS;
        if (ENDED.has(next.status)) return;
      } catch (error) {
        if (stopped) return;
        setFailed(error instanceof Error ? error.message : String(error));
        delay = Math.min(delay * 2, MAX_POLL_MS);
      }

      timer = setTimeout(() => void load(), delay);
    };

    void load();

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [base, finished, id, runId]);

  const stop = async () => {
    const response = await fetch(`${base}/cancel`, { method: 'POST', credentials: 'include' });
    if (!response.ok) {
      setFailed(`Could not stop the run (error ${response.status}).`);

      return;
    }

    share(id, (current) => (current ? { ...current, status: 'cancelled', topics: [] } : current));
  };

  const save = async () => {
    setSaving(true);
    setFailed(undefined);

    try {
      const response = await fetch(`${base}/save`, { method: 'POST', credentials: 'include' });
      if (!response.ok) {
        setFailed(`Could not save the report to Files (error ${response.status}).`);

        return;
      }

      const saved = (await response.json()) as { report: number | string };
      share(id, (current) => (current ? { ...current, report: saved.report } : current));
    } finally {
      setSaving(false);
    }
  };

  return { run, failed, saving, stop, save };
}

function progress(run: Run | undefined): string {
  if (!run || run.status === 'queued') return 'Starting';
  const topics = Array.isArray(run.topics)
    ? run.topics.filter((topic) => typeof topic === 'string')
    : [];

  const shown = topics
    .slice(0, 2)
    .map((topic) => (topic.length > 40 ? `${topic.slice(0, 40)}…` : topic));

  const searching =
    shown.length > 0
      ? `Searching: ${shown.join(' • ')}${topics.length > 2 ? ` +${topics.length - 2} more` : ''}`
      : 'Researching';

  const sources = run.sources ? ` · ${run.sources} source${run.sources === 1 ? '' : 's'}` : '';
  const dropped = run.failedSearches
    ? ` · ${run.failedSearches} search${run.failedSearches === 1 ? '' : 'es'} failed`
    : '';

  return `${searching}${sources}${dropped}`;
}

/** The chat card for `deep_research`: live progress while the run works, then the report beside the chat. */
export function DeepResearchCard({ openPanel, part, placement = 'card' }: ToolRendererProps) {
  const { config } = useConfig();
  const output = part.state === 'output-available' ? started(part.output) : undefined;
  const input = part.input as { title?: string } | undefined;
  const { failed, run, save, saving, stop } = useRun(output?.runId);
  const title = run?.title ?? output?.title ?? input?.title ?? 'Deep research';

  if (part.state === 'output-error' || part.state === 'output-denied') {
    return (
      <ToolCard
        data-part="tool"
        icon="web"
        status={part.state === 'output-error' ? 'error' : 'denied'}
        title={title}
        subtitle={part.state === 'output-error' ? part.errorText : undefined}
      />
    );
  }

  const report = reportID(run);
  const going =
    !failed && (run === undefined || run.status === 'queued' || run.status === 'running');

  const status: ToolCardStatus =
    run?.status === 'done'
      ? 'done'
      : run?.status === 'failed'
        ? 'error'
        : run?.status === 'cancelled'
          ? 'denied'
          : 'running';

  const subtitle =
    run?.status === 'done'
      ? (failed ?? `Report ready · ${run.sources ?? 0} sources`)
      : run?.status === 'failed'
        ? (run.error ?? 'The run failed.')
        : run?.status === 'cancelled'
          ? 'Stopped'
          : (failed ?? progress(run));

  const filePath =
    report !== undefined && output?.filesCollection
      ? `${config.routes.admin}/collections/${output.filesCollection}/${report}`
      : undefined;

  const files =
    run?.status !== 'done' || !output?.filesCollection ? null : filePath ? (
      <Button asChild size="sm" variant="outline">
        <a href={filePath}>Open in Files</a>
      </Button>
    ) : (
      <Button disabled={saving} size="sm" variant="outline" onClick={() => void save()}>
        {saving ? 'Saving…' : 'Save to Files'}
      </Button>
    );

  const stopButton =
    going && output ? (
      <Button size="sm" variant="outline" onClick={() => void stop()}>
        Stop
      </Button>
    ) : null;

  if (placement === 'panel') {
    return (
      <div className="fb-deep-research__panel">
        {files || stopButton ? (
          <div className="fb-deep-research__actions">
            {files}
            {stopButton}
          </div>
        ) : null}
        {run?.status === 'done' && run.markdown ? (
          <div className="fb-deep-research__report">
            <Markdown>{run.markdown}</Markdown>
          </div>
        ) : (
          <p className="fb-deep-research__status" role="status">
            {subtitle}
          </p>
        )}
      </div>
    );
  }

  const open =
    openPanel && run?.status === 'done' ? (
      <Button size="sm" onClick={openPanel}>
        Open report
      </Button>
    ) : openPanel && going && output ? (
      <Button size="sm" variant="outline" onClick={openPanel}>
        Open
      </Button>
    ) : null;

  return (
    <ToolCard
      data-part="tool"
      icon="web"
      status={status}
      title={title}
      subtitle={subtitle}
      footer={
        open || files || stopButton ? (
          <div className="fb-deep-research__actions">
            {open}
            {files}
            {stopButton}
          </div>
        ) : undefined
      }
    />
  );
}
