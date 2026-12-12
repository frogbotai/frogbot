'use client';

import { useEffect } from 'react';

import { Tooltip } from '../components/tooltip.js';
import LoadingIcon from '../icons/icons/LoadingIcon.js';
import MicIcon from '../icons/icons/MicIcon.js';
import { useChatProvider } from './provider.js';
import { useTranscription } from './use-transcription.js';

export function MicControl({
  onText,
  onWaveformChange,
}: {
  onText: (text: string) => void;
  onWaveformChange?: (audioData: Float32Array | null | undefined) => void;
}) {
  const provider = useChatProvider();
  const adapter = provider?.manifest?.transcribe ? provider.adapter : undefined;
  const transcription = useTranscription({
    onText,
    transcribe: async (file) => (await adapter?.transcribe?.(file)) ?? '',
  });

  useEffect(() => {
    onWaveformChange?.(transcription.status === 'recording' ? transcription.audioData : undefined);
  }, [onWaveformChange, transcription.audioData, transcription.status]);

  useEffect(() => () => onWaveformChange?.(undefined), [onWaveformChange]);
  if (!adapter?.transcribe || !transcription.canRecord) return null;
  const recording = transcription.status === 'recording';
  const transcribing = transcription.status === 'transcribing';

  return (
    <div className="fb-mic-control">
      <Tooltip label="Use microphone">
        <div
          className={`fb-mic-control__indicator${recording ? ' fb-mic-control__indicator--active animate-pulse' : ''}`}
        >
          <button
            type="button"
            aria-label="Use microphone"
            aria-busy={transcribing || undefined}
            disabled={transcribing}
            onClick={() => (recording ? transcription.stop() : void transcription.start())}
            className={`fb-mic-control__button fb-slide-up-1${recording || transcribing ? ' fb-mic-control__button--active' : ''}`}
          >
            {transcribing ? (
              <LoadingIcon className="fb-mic-control__spinner" />
            ) : (
              <MicIcon className="fb-mic-control__icon" />
            )}
          </button>
        </div>
      </Tooltip>
      <span role="status" className="fb-mic-control__status">
        {transcribing ? 'Transcribing…' : ''}
      </span>
      {transcription.error && (
        <span role="alert" className="fb-mic-control__error">
          {transcription.error}
        </span>
      )}
    </div>
  );
}
