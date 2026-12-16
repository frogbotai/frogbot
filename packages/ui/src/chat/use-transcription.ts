'use client';

import { useEffect, useRef, useState } from 'react';

import {
  type Dictate,
  type DictationRun,
  startDictation,
  STOP_WAIT_MS,
  type TranscriptionUpdate,
} from './dictation.js';

export type { TranscriptionUpdate } from './dictation.js';

export type TranscriptionStatus = 'idle' | 'recording' | 'transcribing';

const mimeTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];

function recordingType() {
  return mimeTypes.find((type) => MediaRecorder.isTypeSupported(type)) ?? '';
}

function errorMessage(cause: unknown) {
  return typeof cause === 'object' && cause && 'message' in cause
    ? String(cause.message)
    : String(cause);
}

type TranscriptionOptions = {
  dictate?: Dictate;
  transcribe?: (file: File) => Promise<string>;
  onText: (update: TranscriptionUpdate) => void;
  onError?: (error: Error) => void;
};

/**
 * Owns the mic: permission, the stream and start/stop. With `dictate` it streams the mic to it and
 * reports text live; otherwise it records a clip and calls `transcribe` on stop. `stream` is the
 * live microphone while it records, for a waveform.
 */
export function useTranscription(options: TranscriptionOptions) {
  const { stop, ...transcription } = useMic(options);

  return { ...transcription, stop: () => stop() };
}

/**
 * `useTranscription`, plus a link for the composer: `onOpen` runs before `dictate` starts, with a
 * stop that doesn't wait for the last words, and `onClose` after the run's last update.
 */
export function useMic({
  dictate,
  onClose,
  onError,
  onOpen,
  onText,
  transcribe,
}: TranscriptionOptions & { onOpen?: (stopNow: () => void) => void; onClose?: () => void }) {
  const [status, setStatus] = useState<TranscriptionStatus>('idle');
  const [error, setError] = useState<string>();
  const [live, setLive] = useState<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const run = useRef<DictationRun | null>(null);
  const report = useRef({ onClose, onError, onOpen, onText });
  const starting = useRef(false);
  const stream = useRef<MediaStream | null>(null);
  const mounted = useRef(true);
  const canRecord =
    (!!dictate || typeof MediaRecorder !== 'undefined') &&
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia;

  report.current = { onClose, onError, onOpen, onText };

  const fail = (cause: unknown) => {
    const message = errorMessage(cause);

    setError(message);
    report.current.onError?.(new Error(message));
  };

  const cleanup = () => {
    if (mounted.current) setLive(null);
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    recorder.current = null;
  };

  useEffect(
    () => () => {
      mounted.current = false;
      if (recorder.current?.state === 'recording') recorder.current.stop();
      run.current?.stop(0);
      cleanup();
    },
    [],
  );

  const start = async () => {
    if (!canRecord || status !== 'idle' || starting.current) return;
    starting.current = true;
    setError(undefined);
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) return cleanup();
      setLive(stream.current);

      if (dictate) {
        report.current.onOpen?.(() => stop(false));

        const current = startDictation({
          dictate,
          stream: stream.current,
          onText: (update) => report.current.onText(update),
          onEnd: (cause) => {
            if (run.current === current) run.current = null;
            report.current.onClose?.();
            cleanup();
            if (!mounted.current) return;
            if (cause !== undefined) fail(cause);
            setStatus('idle');
          },
        });

        run.current = current;
        setStatus('recording');

        return;
      }

      if (!transcribe) throw new Error('Transcription is unavailable');

      const mimeType = recordingType();
      const chunks: Blob[] = [];
      const mediaRecorder = new MediaRecorder(stream.current, mimeType ? { mimeType } : undefined);
      recorder.current = mediaRecorder;

      mediaRecorder.ondataavailable = ({ data }) => {
        if (data.size) chunks.push(data);
      };

      mediaRecorder.onstop = async () => {
        if (!mounted.current) return;
        setStatus('transcribing');
        try {
          const type = mediaRecorder.mimeType || mimeType || 'audio/webm';
          const extension = type.includes('mp4') ? 'mp4' : 'webm';
          const text = (
            await transcribe(new File(chunks, `recording.${extension}`, { type }))
          ).trim();

          if (!text) throw new Error('No speech detected');
          report.current.onText({ text, partial: '' });
        } catch (cause) {
          fail(cause);
        } finally {
          cleanup();
          if (mounted.current) setStatus('idle');
        }
      };

      mediaRecorder.start();
      setStatus('recording');
    } catch (cause) {
      cleanup();
      fail(cause);
      setStatus('idle');
    } finally {
      starting.current = false;
    }
  };

  const stop = (wait = true) => {
    const current = run.current;

    if (current) {
      cleanup();
      if (wait) setStatus('transcribing');
      current.stop(wait ? STOP_WAIT_MS : 0);

      return;
    }

    if (status === 'recording') recorder.current?.stop();
  };

  return { canRecord, error, start, status, stop, stream: live };
}
