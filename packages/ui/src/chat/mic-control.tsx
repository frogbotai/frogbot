'use client';

import { use, useCallback, useEffect, useRef, useState } from 'react';

import { Tooltip } from '../components/tooltip.js';
import createLucideIcon from '../icons/createLucideIcon.js';
import MicIcon from '../icons/icons/MicIcon.js';
import { ComposerDictationContext } from './composer/context.js';
import { DictationWaveform } from './dictation-waveform.js';
import { useChatProvider } from './provider.js';
import { type TranscriptionUpdate, useMic } from './use-transcription.js';

const StopSquareIcon = createLucideIcon('StopSquare', [
  ['rect', { width: '20', height: '20', x: '2', y: '2', rx: '3' }],
]);

function useElapsed(running: boolean) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!running) return;

    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 250);

    setSeconds(0);

    return () => clearInterval(timer);
  }, [running]);

  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/**
 * The microphone. While it records it grows into a recorder: a live waveform, the time so far and
 * Stop. While the last words arrive, the waveform gives way to "Finishing…".
 */
export function MicControl({
  onText,
  onRecordingChange,
}: {
  /** Each update is the whole dictation so far: show it in place of the last one. */
  onText: (update: TranscriptionUpdate) => void;
  /** Called with `true` when recording starts and `false` once the last words are in. */
  onRecordingChange?: (recording: boolean) => void;
}) {
  const provider = useChatProvider();
  const dictate = provider?.adapter.dictate;
  const transcribe = provider?.manifest?.transcribe ? provider.adapter.transcribe : undefined;
  const dictation = use(ComposerDictationContext);
  const transcription = useMic({
    dictate,
    onClose: dictation?.close,
    onOpen: dictation?.open,
    onText,
    transcribe,
  });

  const recording = transcription.status === 'recording';
  const transcribing = transcription.status === 'transcribing';
  const stopLabel = transcribing ? 'Finishing dictation…' : 'Stop dictation';
  const active = recording || transcribing;
  const elapsed = useElapsed(recording);
  const handoff = useRef(false);
  const takeFocus = useCallback((node: HTMLButtonElement | null) => {
    if (!node || !handoff.current) return;
    handoff.current = false;
    node.focus();
  }, []);

  const keepFocus = (event: { currentTarget: HTMLButtonElement }) => {
    handoff.current = event.currentTarget.matches(':focus-visible');
  };

  useEffect(() => {
    onRecordingChange?.(active);
  }, [onRecordingChange, active]);

  useEffect(() => () => onRecordingChange?.(false), [onRecordingChange]);
  if ((!dictate && !transcribe) || !transcription.canRecord) return null;

  const status = (
    <span role="status" className="fb-mic-control__status">
      {recording ? 'Listening' : transcribing ? 'Finishing dictation' : ''}
    </span>
  );

  const error = transcription.error && (
    <span role="alert" className="fb-mic-control__error">
      {transcription.error}
    </span>
  );

  if (!active) {
    return (
      <div className="fb-mic-control">
        {status}
        <Tooltip label="Dictate">
          <button
            ref={takeFocus}
            type="button"
            aria-label="Dictate"
            onClick={(event) => {
              keepFocus(event);
              void transcription.start();
            }}
            className="fb-mic-control__button fb-slide-up-1"
          >
            <MicIcon className="fb-mic-control__icon" />
          </button>
        </Tooltip>
        {error}
      </div>
    );
  }

  return (
    <div className="fb-mic-control fb-mic-control--recording">
      {status}
      <div className="fb-mic-control__lane">
        {recording && transcription.stream ? (
          <DictationWaveform stream={transcription.stream} />
        ) : (
          <span className="fb-mic-control__finishing">Finishing…</span>
        )}
      </div>
      {recording && (
        <span className="fb-mic-control__time" aria-hidden="true">
          {elapsed}
        </span>
      )}
      <Tooltip label={stopLabel}>
        <button
          ref={takeFocus}
          type="button"
          aria-label={stopLabel}
          aria-busy={transcribing || undefined}
          aria-disabled={transcribing || undefined}
          onClick={(event) => {
            if (transcribing) return;
            keepFocus(event);
            transcription.stop();
          }}
          className="fb-mic-control__button fb-mic-control__stop fb-slide-none"
        >
          {transcribing ? (
            <span className="fb-glow-spinner fb-mic-control__spinner" aria-hidden="true">
              <span className="fb-glow-spinner__ring" />
            </span>
          ) : (
            <StopSquareIcon className="fb-mic-control__stop-icon" />
          )}
        </button>
      </Tooltip>
    </div>
  );
}
