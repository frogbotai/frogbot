import type { RecordChange } from 'frogbot';

export type ChangeStream = {
  close: () => void;
  ended: Promise<void>;
  next: (timeout?: number) => Promise<RecordChange[]>;
  status: number;
};

export async function openChangeStream({
  fetcher = fetch,
  headers,
  token,
  url,
}: {
  fetcher?: (url: string, init: RequestInit) => Promise<Response>;
  headers?: Record<string, string>;
  token?: string;
  url: string;
}): Promise<ChangeStream> {
  const controller = new AbortController();
  const response = await fetcher(url, {
    headers: headers ?? (token ? { Authorization: `JWT ${token}` } : {}),
    signal: controller.signal,
  });

  const close = () => controller.abort();

  if (!response.ok || !response.body) {
    return {
      close,
      ended: Promise.resolve(),
      next: () => Promise.reject(new Error('No stream.')),
      status: response.status,
    };
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  const messages: RecordChange[][] = [];
  const waiting: ((changes: RecordChange[]) => void)[] = [];
  let buffer = '';

  const ended = (async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read();

        if (done) return;

        buffer += value;

        let end = buffer.indexOf('\n\n');

        while (end !== -1) {
          const block = buffer.slice(0, end);

          buffer = buffer.slice(end + 2);
          end = buffer.indexOf('\n\n');

          const data = block
            .split('\n')
            .find((line) => line.startsWith('data: '))
            ?.slice(6);

          if (!block.includes('event: changes') || data === undefined) continue;

          const changes = JSON.parse(data) as RecordChange[];
          const resolve = waiting.shift();

          if (resolve) resolve(changes);
          else messages.push(changes);
        }
      }
    } catch {
      return;
    }
  })();

  const next = (timeout = 5_000) => {
    const queued = messages.shift();

    if (queued) return Promise.resolve(queued);

    return new Promise<RecordChange[]>((resolve, reject) => {
      const timer = setTimeout(() => {
        waiting.splice(waiting.indexOf(settle), 1);
        reject(new Error('No change message arrived.'));
      }, timeout);

      const settle = (changes: RecordChange[]) => {
        clearTimeout(timer);
        resolve(changes);
      };

      waiting.push(settle);
    });
  };

  return { close, ended, next, status: response.status };
}
