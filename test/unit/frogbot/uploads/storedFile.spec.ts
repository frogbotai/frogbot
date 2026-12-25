import { expect, it, vi } from 'vitest';

import { readStoredBytes } from '../../../../packages/frogbot/src/uploads/storedFile.js';

function unfinishedFile() {
  const cancelled = vi.fn();

  const file = new ReadableStream<Uint8Array>({
    start: (controller) => controller.enqueue(new Uint8Array(1024)),
    cancel: cancelled,
  });

  const req = {
    context: {},
    frogbot: {
      createRequest: () => Promise.resolve({}),
      config: {
        _internal: {
          payloadConfig: Promise.resolve({
            collections: [{ slug: 'media', upload: { handlers: [() => new Response(file)] } }],
          }),
        },
      },
    },
  };

  return { cancelled, req: req as never };
}

const media = { collection: 'media', doc: { id: 1, filename: 'a.bin' }, label: 'a.bin' };

it.each([
  { when: 'the caller stops', signal: () => AbortSignal.timeout(20), timeoutMs: 5_000 },
  { when: 'the read times out', signal: () => undefined, timeoutMs: 20 },
])('stops reading from a storage handler when $when', async ({ signal, timeoutMs }) => {
  const { cancelled, req } = unfinishedFile();

  await expect(readStoredBytes({ ...media, req, signal: signal(), timeoutMs })).rejects.toThrow();

  await vi.waitFor(() => expect(cancelled).toHaveBeenCalledOnce());
});
