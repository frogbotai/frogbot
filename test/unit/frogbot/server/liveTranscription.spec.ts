import { describe, expect, it } from 'vitest';

import type { FrogBot } from '../../../../packages/frogbot/src/frogbot.js';
import { openLiveTranscription } from '../../../../packages/frogbot/src/server/live-transcription.js';
import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';

describe('openLiveTranscription', () => {
  it('aborts the vendor call when the client leaves while the model is still opening', async () => {
    const client = new AbortController();
    let vendorSignal: AbortSignal | undefined;

    const frogbot = {
      config: { ai: { routers: {} } },
      gateway: { registry: { bedrock: {} } },
      logger: { warn: () => undefined },
      streamTranscribe: async ({ abortSignal }: { abortSignal: AbortSignal }) => {
        vendorSignal = abortSignal;
        client.abort();
        await Promise.resolve();

        return { fullStream: new ReadableStream() };
      },
    } as unknown as FrogBot;

    const response = await openLiveTranscription({
      frogbot,
      req: { user: { id: 1, collection: 'users' } } as unknown as FrogBotRequest,
      request: new Request('http://localhost/api/v1/audio/transcriptions/live', {
        method: 'POST',
        body: JSON.stringify({ model: 'bedrock/transcribe', sampleRate: 24_000 }),
        signal: client.signal,
      }),
    });

    expect(vendorSignal?.aborted).toBe(true);

    await response.body?.cancel();
  });
});
