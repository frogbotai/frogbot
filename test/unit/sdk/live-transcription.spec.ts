import { describe, expect, it } from 'vitest';

import { FrogBotSDKError } from '../../../packages/sdk/src/index';
import { liveTranscription } from '../../../packages/sdk/src/liveTranscription';

const encoder = new TextEncoder();

async function* speech() {
  yield await Promise.resolve(new Uint8Array(4800));
}

function dictate({
  audio = speech(),
  status = 204,
  reply,
}: {
  audio?: AsyncIterable<Uint8Array>;
  status?: number;
  reply?: string;
}) {
  const send = (path: string, { signal }: RequestInit) => {
    if (!path.endsWith('/live')) {
      const body = { error: { message: 'No live dictation with this id.' } };

      return Promise.reject(
        new FrogBotSDKError({ body, response: Response.json(body, { status }) }),
      );
    }

    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('event: session\ndata: {"id":"one"}\n\n'));

        signal?.addEventListener('abort', () => controller.error(signal.reason), { once: true });

        if (status !== 404) return;

        setTimeout(() => {
          if (reply) {
            controller.enqueue(encoder.encode(`event: error\ndata: {"code":"${reply}"}\n\n`));
          }

          controller.close();
        }, 50);
      },
    });

    return Promise.resolve(new Response(body));
  };

  return async () => {
    for await (const _ of liveTranscription(send, {
      model: 'openai/gpt-realtime-whisper',
      audio,
      sampleRate: 24_000,
    })) {
      void _;
    }
  };
}

describe('liveTranscription', () => {
  it("throws the server's reason when a chunk finds the dictation already closed", async () => {
    await expect(dictate({ status: 404, reply: 'unavailable' })).rejects.toMatchObject({
      code: 'unavailable',
    });
  });

  it('fails when a chunk finds no dictation and the server closes without saying why', async () => {
    await expect(dictate({ status: 404 })).rejects.toMatchObject({ code: 'failed' });
  });

  it('fails at once when the audio stops with an error that has no reason', async () => {
    const audio = new ReadableStream<Uint8Array>({ start: (controller) => controller.error() });

    await expect(dictate({ audio })).rejects.toMatchObject({ code: 'failed' });
  });

  it('fails at once when a chunk is refused for another reason', async () => {
    const started = Date.now();

    await expect(dictate({ status: 500 })).rejects.toMatchObject({ code: 'failed' });
    expect(Date.now() - started).toBeLessThan(500);
  });
});
