import type { ChatPlatformAdapter } from './adapter.js';

/**
 * What the mic reports: `text` is every settled word of this dictation, `partial` the unsettled
 * tail. Each update replaces the last one; the last update of a dictation has an empty `partial`.
 */
export type TranscriptionUpdate = { text: string; partial: string };

export type Dictate = NonNullable<ChatPlatformAdapter['dictate']>;

/** How long Stop waits for the adapter's last words: above every service's p99 in Pipecat's STT benchmark. */
export const STOP_WAIT_MS = 2000;

export function joinWords(before: string, after: string) {
  if (!before) return after.trimStart();
  if (!after.trim()) return before;

  return /\s$/.test(before) || /^\s/.test(after) ? before + after : `${before} ${after}`;
}

export type DictationRun = {
  /** Ends the run: aborts the adapter, then commits after it resolves or `wait` ms pass. */
  stop: (wait: number) => void;
};

export function startDictation({
  dictate,
  onEnd,
  onText,
  stream,
}: {
  dictate: Dictate;
  stream: MediaStream;
  onText: (update: TranscriptionUpdate) => void;
  onEnd: (error?: unknown) => void;
}): DictationRun {
  const controller = new AbortController();
  let settled = '';
  let partial = '';
  let shown = false;
  let closed = false;
  let stopping = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const emit = () => {
    const update = { text: settled, partial: joinWords(settled, partial).slice(settled.length) };

    if (!shown && !update.text && !update.partial) return;
    shown = true;
    onText(update);
  };

  const close = (failed: boolean, error?: unknown) => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    if (!failed) settled = joinWords(settled, partial);
    partial = '';
    emit();
    onEnd(failed ? (error ?? new Error('Dictation failed')) : undefined);
  };

  void Promise.resolve()
    .then(() =>
      dictate({
        stream,
        signal: controller.signal,
        onText: ({ final, text }) => {
          if (closed) return;
          if (final) {
            settled = joinWords(settled, text);
            partial = '';
          } else {
            partial = text;
          }

          emit();
        },
      }),
    )
    .then(
      () => close(false),
      (error: unknown) => close(!stopping, error),
    );

  return {
    stop: (wait) => {
      if (closed) return;
      stopping = true;
      controller.abort();
      if (wait > 0) timer = setTimeout(() => close(false), wait);
      else close(false);
    },
  };
}
