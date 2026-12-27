import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ThreadImpl } from '../../../packages/frogbot/node_modules/chat/dist/index.js';
import { pieceFactoryDefinition } from '../../../packages/frogbot/src/pieces/definePiece.js';
import { createDiscord } from '../../../packages/pieces/piece-discord/src/index.js';

const editsPerWindow = 5;
const windowMs = 5_000;

function discordThread(channelId = '42') {
  const adapter = pieceFactoryDefinition(createDiscord).channel!.adapter({
    auth: { botToken: 'discord_test_token' },
    options: { applicationId: '123456789', publicKey: '00'.repeat(32) },
  });

  const id = `discord:1:${channelId}`;

  return new ThreadImpl({ id, channelId: id, adapter, stateAdapter: {} as never });
}

function refusal(retryAfter: number) {
  return Response.json(
    { message: 'You are being rate limited.', retry_after: retryAfter, global: false },
    { status: 429 },
  );
}

function rateLimitedDiscord() {
  const messages = new Map<string, string>();
  const windows = new Map<string, { start: number; count: number }>();
  let early = 0;
  let refused = 0;
  let openAt = 0;

  const request = vi.fn((url: string, { method, body }: RequestInit) => {
    const { content } = JSON.parse(String(body)) as { content: string };
    const key = `${method} ${url.split('/messages')[0]}`;
    const current = windows.get(key);

    const window =
      current && Date.now() - current.start < windowMs ? current : { start: Date.now(), count: 0 };

    windows.set(key, window);

    if (Date.now() < openAt) early++;

    if (++window.count > editsPerWindow) {
      refused++;
      openAt = window.start + windowMs;

      return Promise.resolve(refusal((openAt - Date.now()) / 1000));
    }

    const id = method === 'POST' ? String(messages.size + 1) : url.split('/').at(-1)!;

    messages.set(id, content);

    return Promise.resolve(Response.json({ id, content }));
  });

  vi.stubGlobal('fetch', request);

  return { messages, request, counts: () => ({ early, refused }) };
}

function words(count: number) {
  return new ReadableStream<string>({
    start(controller) {
      let index = 0;

      const timer = setInterval(() => {
        controller.enqueue(`w${++index} `);

        if (index < count) return;

        clearInterval(timer);
        controller.close();
      }, 20);
    },
  });
}

async function settle<T>(work: Promise<T>) {
  const result = work.then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );

  await vi.runAllTimersAsync();

  return result;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Discord channel adapter', () => {
  it.each([180, 205, 230, 255, 280, 305, 330, 355])(
    'shows the whole %i-word reply when Discord refuses edits',
    async (count) => {
      const discord = rateLimitedDiscord();

      expect(await settle(discordThread().post(words(count)))).not.toHaveProperty('error');

      expect(discord.counts().refused).toBeGreaterThan(0);
      expect(discord.counts().early).toBe(0);
      expect(discord.messages.get('1')?.trim().split(' ')).toHaveLength(count);
    },
  );

  it('sends a refused new message again', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(refusal(2))
      .mockResolvedValueOnce(Response.json({ id: '1' }));

    vi.stubGlobal('fetch', request);

    const posted = discordThread().post('Hello');

    await vi.advanceTimersByTimeAsync(1_999);

    expect(request).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);

    await expect(posted).resolves.toMatchObject({ id: '1' });
  });

  it.each([
    { name: 'gives up after three retries', response: () => refusal(1), calls: 4 },
    { name: 'does not wait longer than two minutes', response: () => refusal(3_600), calls: 1 },
    {
      name: 'does not retry a refusal without a wait',
      response: () => new Response('<html>', { status: 429 }),
      calls: 1,
    },
    {
      name: 'does not retry another error',
      response: () => Response.json({ message: 'Missing Access', code: 50001 }, { status: 403 }),
      calls: 1,
    },
  ])('$name', async ({ response, calls }) => {
    const request = vi.fn(() => Promise.resolve(response()));

    vi.stubGlobal('fetch', request);

    expect(await settle(discordThread().post('Hello'))).toHaveProperty('error');
    expect(request).toHaveBeenCalledTimes(calls);
  });
});
