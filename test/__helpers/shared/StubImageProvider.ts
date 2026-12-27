import { once } from 'node:events';
import { createServer } from 'node:http';

export type StubImageCall = { path: string; body: string };

export type StubImageProvider = {
  calls: StubImageCall[];
  /** Answers every request with a 500 while set. */
  failing: boolean;
  /** Each answer waits for this. */
  hold: Promise<void>;
  reset: () => void;
  close: () => Promise<void>;
};

/** A two-pixel PNG, as base64. */
export const STUB_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAADUlEQVR4nGNgaGAAIgADhwEBNuNewQAAAABJRU5ErkJggg==';

function imageCount({ path, body }: StubImageCall): number {
  const n = path.endsWith('/generations')
    ? (JSON.parse(body) as { n?: number }).n
    : Number(/name="n"\r\n\r\n(\d+)/.exec(body)?.[1]);

  return n || 1;
}

/** An OpenAI-shaped image API that answers with as many copies of `png` as the request asks for. */
export async function startStubImageProvider(
  port: number,
  png = STUB_PNG,
): Promise<StubImageProvider> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];

    req.on('data', (chunk: Buffer) => chunks.push(chunk));

    req.on('end', () => {
      const call = { path: req.url ?? '', body: Buffer.concat(chunks).toString('utf8') };

      const [status, reply] = provider.failing
        ? [500, { error: { message: 'The image service is down.' } }]
        : [200, { created: 1, data: Array(imageCount(call)).fill({ b64_json: png }) }];

      provider.calls.push(call);

      void provider.hold.then(() => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(reply));
      });
    });
  });

  const provider: StubImageProvider = {
    calls: [],
    failing: false,
    hold: Promise.resolve(),
    reset: () => {
      provider.calls.length = 0;
      provider.failing = false;
      provider.hold = Promise.resolve();
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };

  server.listen(port, '127.0.0.1');
  await once(server, 'listening');

  return provider;
}
