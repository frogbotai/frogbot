'use client';

import './MediaCard.css';

import { Button } from '@frogbotai/ui';
import { useConfig } from '@frogbotai/ui/admin';
import {
  ToolActionsContext,
  ToolCard,
  ToolCardLineContext,
  type ToolCardStatus,
  toolCardStatus,
  type ToolRendererProps,
  useToolApprovalFooter,
} from '@frogbotai/ui/chat/tools';
import { use, useCallback, useEffect, useState } from 'react';

import { useFileURL } from './lookup.js';
import {
  aspectOf,
  Caption,
  Failure,
  failureTitle,
  type File,
  frameStyle,
  type Input,
  isFile,
  Placeholder,
} from './MediaCard.js';
import { useOpen } from './open.js';

type Status = 'queued' | 'running' | 'saving' | 'done' | 'cancelled' | 'failed';

type Job = {
  status: Status;
  createdAt?: string;
  file?: File;
  error?: string;
  unavailable?: boolean;
};

const POLL_MS = 3000;
const EXPECTED_MS = 120_000;
const FINISHED: readonly Status[] = ['done', 'cancelled', 'failed'];

const UNAVAILABLE: Record<number, string> = {
  401: 'Sign in again to see this video.',
  403: "This video isn't available to you.",
  404: "This video isn't available to you.",
};

function jobIdOf(output: unknown): string | undefined {
  const id = (output as { jobId?: unknown } | undefined)?.jobId;

  return typeof id === 'string' && id ? id : undefined;
}

function toJob(value: unknown): Job | undefined {
  const job = value as Partial<Job> | undefined;
  if (!job || typeof job.status !== 'string') return undefined;

  return {
    status: job.status,
    ...(typeof job.createdAt === 'string' ? { createdAt: job.createdAt } : {}),
    ...(isFile(job.file) ? { file: job.file } : {}),
    ...(typeof job.error === 'string' ? { error: job.error } : {}),
  };
}

function useJob(jobId: string | undefined) {
  const { config } = useConfig();
  const [job, setJob] = useState<Job | undefined>();
  const [cancelling, setCancelling] = useState(false);
  const base = jobId
    ? `${config.serverURL}${config.routes.api}/ai-media/videos/${encodeURIComponent(jobId)}`
    : undefined;

  const finished = job ? FINISHED.includes(job.status) : false;

  useEffect(() => {
    if (!base || finished) return;

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    const read = () => {
      fetch(base, { credentials: 'include', signal: controller.signal })
        .then(async (response) => {
          const error = UNAVAILABLE[response.status];

          if (error) {
            setJob({ status: 'failed', error, unavailable: true });

            return;
          }

          const next = response.ok ? toJob(await response.json()) : undefined;

          if (next) setJob(next);
          if (!next || !FINISHED.includes(next.status)) timer = setTimeout(read, POLL_MS);
        })
        .catch(() => {
          if (!controller.signal.aborted) timer = setTimeout(read, POLL_MS);
        });
    };

    read();

    return () => {
      controller.abort();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [base, finished]);

  const cancel = useCallback(() => {
    if (!base) return;
    setCancelling(true);

    fetch(`${base}/cancel`, { method: 'POST', credentials: 'include' })
      .then(async (response) => {
        const next = response.ok ? toJob(await response.json()) : undefined;
        if (next) setJob(next);
      })
      .catch(() => undefined)
      .finally(() => setCancelling(false));
  }, [base]);

  return { job, cancel, cancelling };
}

function Video({ file, input }: { file: File; input: Input }) {
  const open = useOpen(file);
  const loaded = useFileURL(file);

  const video = loaded.failed ? (
    <span className="fb-media-card__missing">Video unavailable</span>
  ) : loaded.url ? (
    <video
      aria-label={file.alt}
      className="fb-media-card__image"
      muted
      playsInline
      preload="metadata"
      src={loaded.url}
    />
  ) : null;

  return (
    <div className="fb-media-card__frame" style={frameStyle(aspectOf(input, file))}>
      {open ? (
        <button
          aria-label={`Open ${file.alt || file.filename} beside the chat`}
          className="fb-media-card__open fb-slide-none"
          type="button"
          onClick={open}
        >
          {video}
        </button>
      ) : (
        video
      )}
    </div>
  );
}

function cardStatus(callStatus: ToolCardStatus, job: Job | undefined): ToolCardStatus {
  if (callStatus !== 'done') return callStatus;
  if (!job) return 'running';
  if (job.status === 'done') return 'done';
  if (job.status === 'failed') return 'error';

  return job.status === 'cancelled' ? 'stopped' : 'running';
}

/**
 * The chat card for `generate_video`: the job's progress with Cancel while the video is made, then
 * the video with the prompt under it, with Copy prompt and Download. A click opens it beside the chat. Progress counts
 * from when the job was queued, so reopening the chat picks up where it was.
 */
export function VideoCard({ part }: ToolRendererProps) {
  const actions = use(ToolActionsContext);
  const approval = useToolApprovalFooter(part);
  const line = use(ToolCardLineContext);
  const [mountedAt] = useState(() => Date.now());
  const input = (part.input ?? {}) as Input;
  const jobId = part.state === 'output-available' ? jobIdOf(part.output) : undefined;
  const { job, cancel, cancelling } = useJob(jobId);
  const status = cardStatus(toolCardStatus(part, actions?.aborted), job);
  const error = part.state === 'output-error' ? part.errorText : job?.error;
  const startedAt = job?.createdAt ? Date.parse(job.createdAt) : mountedAt;
  const shape = { ...input, aspectRatio: input.aspectRatio ?? '16:9' };
  const canCancel = !actions?.isReadonly && (job?.status === 'queued' || job?.status === 'running');
  const working = job?.status === 'saving' ? 'Saving video' : 'Creating video';
  const cancelled = job?.status === 'cancelled';
  const unavailable = job?.unavailable === true;

  const failure = unavailable
    ? 'Video unavailable'
    : cancelled
      ? 'Video generation cancelled'
      : failureTitle('Video', error, status === 'stopped');

  const body =
    status === 'running' ? (
      <Placeholder
        expectedMs={EXPECTED_MS}
        input={shape}
        label={`${working}…`}
        startedAt={startedAt}
      >
        {canCancel ? (
          <Button disabled={cancelling} size="sm" variant="outline" onClick={cancel}>
            Cancel
          </Button>
        ) : null}
      </Placeholder>
    ) : status === 'error' || status === 'stopped' ? (
      <Failure
        error={error}
        input={shape}
        kind="video"
        retry={!cancelled && !unavailable}
        title={failure}
      />
    ) : status === 'done' && job?.file ? (
      <Video file={job.file} input={shape} />
    ) : null;

  return (
    <ToolCard
      className="fb-media-card"
      data-part="tool"
      defaultOpen={!line}
      footer={approval}
      icon="video"
      status={status}
      subtitle={shape.aspectRatio}
      title={status === 'running' ? working : 'Generate video'}
    >
      <div className="fb-media-card__body">
        {body}
        <Caption
          file={status === 'done' ? job?.file : undefined}
          kind="video"
          prompt={input.prompt}
        />
      </div>
    </ToolCard>
  );
}
