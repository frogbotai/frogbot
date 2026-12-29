import { AILiveTranscriptionError, type FrogBotSDK } from '@frogbotai/sdk';

import type { ChatPlatformAdapter } from '../adapter.js';
import { STOP_WAIT_MS } from '../dictation.js';
import { pcmChunks } from '../pcm-chunks.js';

type DictateOptions = Parameters<NonNullable<ChatPlatformAdapter['dictate']>>[0];

const SAMPLE_RATE = 24_000;

const MESSAGES: Partial<Record<AILiveTranscriptionError['code'], string>> = {
  'no-speech': 'No speech detected',
  unavailable: 'Transcription is unavailable',
};

/**
 * Streams the mic to the FrogBot server's live route. Stopping ends the audio and waits for the
 * last words; a failure throws one of the mic's messages.
 */
export async function dictateLive({
  sdk,
  model,
  language,
  stream,
  signal,
  onText,
}: DictateOptions & { sdk: FrogBotSDK; model: string; language?: string }): Promise<void> {
  const audio = pcmChunks(stream, { sampleRate: SAMPLE_RATE });
  const drop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stop = () => {
    void audio.return(undefined);
    timer = setTimeout(() => drop.abort(), STOP_WAIT_MS);
  };

  if (signal.aborted) stop();
  else signal.addEventListener('abort', stop, { once: true });

  try {
    const updates = sdk.ai.streamTranscribe(
      { model, audio, sampleRate: SAMPLE_RATE, ...(language && { language }) },
      { signal: drop.signal },
    );

    for await (const update of updates) onText(update);
  } catch (error) {
    if (drop.signal.aborted) return;

    const code = error instanceof AILiveTranscriptionError ? error.code : 'failed';

    throw new Error(MESSAGES[code] ?? 'Dictation failed', { cause: error });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
    void audio.return(undefined);
  }
}
