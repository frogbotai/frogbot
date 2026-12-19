'use client';

import './DeepResearchCard.css';

import { Button } from '@frogbotai/ui';
import { useConfig } from '@frogbotai/ui/admin';
import { copyMarkdown, Markdown } from '@frogbotai/ui/chat';
import { ToolCard, type ToolCardStatus, type ToolRendererProps } from '@frogbotai/ui/chat/tools';
import { Fragment, type ReactNode, useState } from 'react';

import { adminDocumentPath } from './adminPath.js';
import { type Run, useRun } from './runStore.js';
import { useStopConfirm } from './stopConfirm.js';

type Started = { runId: string; title: string; filesCollection?: string };

type Source = { url: string; title: string };

function started(output: unknown): Started | undefined {
  const value = output as Partial<Started> | undefined;

  return typeof value?.runId === 'string' && typeof value.title === 'string'
    ? (value as Started)
    : undefined;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
}

function isSource(item: unknown): item is Source {
  return (
    typeof item === 'object' &&
    item !== null &&
    'url' in item &&
    typeof item.url === 'string' &&
    'title' in item &&
    typeof item.title === 'string'
  );
}

function sourceList(value: unknown): Source[] {
  return Array.isArray(value) ? value.filter(isSource) : [];
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function reportID(run: Run | undefined): number | string | undefined {
  const report = run?.report;

  return report && typeof report === 'object' ? report.id : (report ?? undefined);
}

function downloadName(title: string): string {
  return `${title.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'Research report'}.md`;
}

function searching(run: Run): string | undefined {
  const topics = strings(run.topics);
  const failed = run.failedSearches ? `${plural(run.failedSearches, 'search')} failed` : '';
  if (topics.length === 0) return failed || undefined;
  const more = topics.length > 2 ? ` +${topics.length - 2} more` : '';

  return `Searching: ${topics.slice(0, 2).join(' • ')}${more}${failed ? ` · ${failed}` : ''}`;
}

/** The chat card for `deep_research`: live progress while the run works, then the report beside the chat. */
export function DeepResearchCard({ openPanel, part, placement = 'card' }: ToolRendererProps) {
  const { config } = useConfig();
  const output = part.state === 'output-available' ? started(part.output) : undefined;
  const input = part.input as { title?: string } | undefined;
  const base = `${config.serverURL}${config.routes.api}/deep-research-runs/${encodeURIComponent(output?.runId ?? '')}`;
  const view = useRun(output?.runId, base);
  const [confirming, setConfirming] = useStopConfirm(output?.runId);
  const [copied, setCopied] = useState(false);
  const [, rerender] = useState(0);
  const { run } = view;
  const title = run?.title ?? output?.title ?? input?.title ?? 'Deep research';

  if (part.state === 'output-error' || part.state === 'output-denied') {
    const reason = part.state === 'output-error' ? part.errorText : undefined;

    return (
      <ToolCard
        data-part="tool"
        icon="web"
        status={part.state === 'output-error' ? 'error' : 'denied'}
        title={title}
        footer={reason ? <p className="fb-deep-research__detail">{reason}</p> : undefined}
      />
    );
  }

  const going =
    !view.ended && (run === undefined || run.status === 'queued' || run.status === 'running');

  const writing = run?.phase === 'writing';
  const done = run?.status === 'done';
  const cited = Array.isArray(run?.cited) ? sourceList(run.cited).length : (run?.sources ?? 0);
  const status: ToolCardStatus = view.ended
    ? 'error'
    : done
      ? 'done'
      : run?.status === 'failed'
        ? 'error'
        : run?.status === 'cancelled'
          ? 'stopped'
          : 'running';

  const subtitle =
    view.ended || run?.status === 'failed' || run?.status === 'cancelled'
      ? undefined
      : done
        ? plural(cited, 'source')
        : writing
          ? 'Writing the report'
          : run?.sources
            ? plural(run.sources, 'source')
            : 'Starting';

  const detail =
    view.notice ??
    view.ended ??
    view.reconnecting ??
    (run?.status === 'failed'
      ? (run.error ?? 'The run failed.')
      : run && going && !writing
        ? run.finishNow
          ? 'Wrapping up: writing the report from what it found.'
          : searching(run)
        : done && run.cutOff
          ? 'Report cut off'
          : undefined);

  const report = reportID(run);
  const filePath =
    report !== undefined && output?.filesCollection
      ? adminDocumentPath(config.routes.admin, output.filesCollection, report)
      : undefined;

  const files =
    !done || !output?.filesCollection ? null : filePath ? (
      <Button asChild size="sm" variant="outline">
        <a href={filePath}>Open in Files</a>
      </Button>
    ) : (
      <Button
        disabled={view.busy === 'save'}
        size="sm"
        title="Copies the report to Files, where anyone the files collection lets read it can"
        variant="outline"
        onClick={() => void view.save()}
      >
        {view.busy === 'save' ? 'Saving…' : 'Save to Files'}
      </Button>
    );

  const notify =
    going &&
    !confirming &&
    typeof Notification !== 'undefined' &&
    Notification.permission === 'default' ? (
      <Button
        size="sm"
        variant="ghost"
        onClick={() => void Notification.requestPermission().then(() => rerender((n) => n + 1))}
      >
        Notify me when it's done
      </Button>
    ) : null;

  const confirm = (action: () => Promise<void>) => () => {
    setConfirming(false);
    void action();
  };

  const stopping =
    !going || !output ? null : confirming ? (
      <>
        <span className="fb-deep-research__confirm">Stop this research?</span>
        {writing || run?.finishNow || !run?.sources ? null : (
          <Button size="sm" onClick={confirm(view.finish)}>
            Write report now
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={confirm(view.stop)}>
          Stop and discard
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
          Keep researching
        </Button>
      </>
    ) : (
      <Button size="sm" variant="outline" onClick={() => setConfirming(true)}>
        Stop
      </Button>
    );

  const again =
    !view.ended && (run?.status === 'failed' || run?.status === 'cancelled') ? (
      <Button
        disabled={view.busy === 'retry'}
        size="sm"
        variant="outline"
        onClick={() => void view.retry()}
      >
        Try again
      </Button>
    ) : null;

  const actions = (...items: ReactNode[]) =>
    items.some(Boolean) ? (
      <div className="fb-deep-research__actions">
        {items.map((item, index) => (
          <Fragment key={index}>{item}</Fragment>
        ))}
      </div>
    ) : null;

  if (placement === 'panel') {
    const markdown = done ? run.markdown : undefined;
    const exports = markdown ? (
      <>
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            void copyMarkdown(markdown).then((ok) => {
              setCopied(ok);
              if (ok) setTimeout(() => setCopied(false), 2000);
            })
          }
        >
          {copied ? 'Copied' : 'Copy'}
        </Button>
        <Button asChild size="sm" variant="outline">
          <a
            download={downloadName(title)}
            href={`data:text/markdown;charset=utf-8,${encodeURIComponent(markdown)}`}
          >
            Download .md
          </a>
        </Button>
      </>
    ) : null;

    return (
      <div className="fb-deep-research__panel">
        {actions(exports, files, again, notify, stopping)}
        {markdown ? (
          <>
            {view.notice ? <p className="fb-deep-research__detail">{view.notice}</p> : null}
            <div className="fb-deep-research__report">
              <Markdown>{markdown}</Markdown>
            </div>
          </>
        ) : (
          <Progress
            run={run}
            status={
              detail &&
              (run?.status !== 'running' || run.finishNow || view.notice || view.reconnecting)
                ? detail
                : run?.status === 'cancelled'
                  ? 'Stopped. Nothing was kept.'
                  : run?.status === 'running' && run.sources
                    ? `Researching: ${plural(run.sources, 'source')} found so far${
                        run.failedSearches
                          ? ` · ${plural(run.failedSearches, 'search')} failed`
                          : ''
                      }`
                    : (subtitle ?? 'Starting')
            }
          />
        )}
      </div>
    );
  }

  const open =
    openPanel && done ? (
      <Button size="sm" onClick={openPanel}>
        Open report
      </Button>
    ) : openPanel && going && output && !confirming ? (
      <Button size="sm" variant="outline" onClick={openPanel}>
        Open
      </Button>
    ) : null;

  const buttons = actions(open, files, again, notify, stopping);

  return (
    <ToolCard
      className="fb-deep-research__card"
      data-part="tool"
      icon="web"
      status={status}
      title={title}
      subtitle={subtitle}
      footer={
        detail || buttons ? (
          <>
            {detail ? <p className="fb-deep-research__detail">{detail}</p> : null}
            {buttons}
          </>
        ) : undefined
      }
    />
  );
}

function Progress({ run, status }: { run: Run | undefined; status: string }) {
  const going = run?.status === 'queued' || run?.status === 'running';
  const topics = going ? strings(run.topics) : [];
  const recent = going ? sourceList(run.recent) : [];

  return (
    <>
      <p className="fb-deep-research__status" role="status">
        {going && run.phase === 'writing'
          ? `Writing the report from ${plural(run.sources ?? 0, 'source')}`
          : status}
      </p>
      {topics.length > 0 ? (
        <section className="fb-deep-research__section">
          <h3>Searching</h3>
          <ul className="fb-deep-research__queries">
            {topics.map((topic) => (
              <li key={topic}>{topic}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {recent.length > 0 ? (
        <section className="fb-deep-research__section">
          <h3>Latest sources</h3>
          <ul className="fb-deep-research__feed">
            {[...recent].reverse().map((source) => (
              <li key={source.url}>
                <a href={source.url} rel="noreferrer" target="_blank">
                  {source.title || source.url}
                </a>
                <span>{host(source.url)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
