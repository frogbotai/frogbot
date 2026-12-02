import { expect } from 'vitest';

import { parseSse } from '../../__helpers/gateway/parse-sse.js';
import { type LiveApp, postRaw } from './routes.js';
import { chat, type ChatBody, type ResponsesBody } from './userScenarios.js';

const HANDBOOK = Array.from(
  { length: 320 },
  (_, index) =>
    `Rule ${index + 1}: the ${['north', 'south', 'east', 'west'][index % 4]} pond keeper logs visitor ${index * 7} before feeding ${['koi', 'frogs', 'newts', 'ducks'][index % 4]}.`,
).join('\n');

const CACHE_SYSTEM = `You are the FrogBot pond assistant. Follow the handbook exactly.\n\n${HANDBOOK}`;

const CACHE_QUESTION = 'How many rules does the handbook have? Reply with just the number.';

export type CacheWire = 'chat' | 'chat-stream' | 'messages-stream' | 'responses-stream';

async function cachedTokens(app: LiveApp, model: string, wire: CacheWire): Promise<number> {
  const cacheControl = { type: 'ephemeral' };

  if (wire === 'chat') {
    const body = await chat(app, {
      model,
      max_tokens: 512,
      messages: [
        {
          role: 'system',
          content: [{ type: 'text', text: CACHE_SYSTEM, cache_control: cacheControl }],
        },
        { role: 'user', content: CACHE_QUESTION },
      ],
    });

    return body.usage?.prompt_tokens_details?.cached_tokens ?? 0;
  }

  if (wire === 'chat-stream') {
    const response = await postRaw(app, '/v1/chat/completions', {
      model,
      max_tokens: 512,
      stream: true,
      stream_options: { include_usage: true },
      messages: [
        {
          role: 'system',
          content: [{ type: 'text', text: CACHE_SYSTEM, cache_control: cacheControl }],
        },
        { role: 'user', content: CACHE_QUESTION },
      ],
    });

    expect(response.status).toBe(200);

    const chunks = parseSse(await response.text())
      .filter((frame) => frame.data !== '[DONE]')
      .map((frame) => JSON.parse(frame.data) as ChatBody);

    return chunks.at(-1)?.usage?.prompt_tokens_details?.cached_tokens ?? 0;
  }

  if (wire === 'messages-stream') {
    const response = await postRaw(app, '/v1/messages', {
      model,
      max_tokens: 512,
      stream: true,
      system: [{ type: 'text', text: CACHE_SYSTEM, cache_control: cacheControl }],
      messages: [{ role: 'user', content: CACHE_QUESTION }],
    });

    expect(response.status).toBe(200);

    const events = parseSse(await response.text()).map(
      (frame) =>
        JSON.parse(frame.data) as {
          message?: { usage?: { cache_read_input_tokens?: number } };
          usage?: { cache_read_input_tokens?: number };
        },
    );

    return Math.max(
      0,
      ...events.map(
        (event) =>
          event.usage?.cache_read_input_tokens ??
          event.message?.usage?.cache_read_input_tokens ??
          0,
      ),
    );
  }

  const response = await postRaw(app, '/v1/responses', {
    model,
    max_output_tokens: 512,
    stream: true,
    instructions: CACHE_SYSTEM,
    input: CACHE_QUESTION,
  });

  expect(response.status).toBe(200);

  const terminal = parseSse(await response.text())
    .map((frame) => JSON.parse(frame.data) as { type?: string; response?: ResponsesBody })
    .find((event) => event.type === 'response.completed' || event.type === 'response.incomplete');

  return terminal?.response?.usage?.input_tokens_details?.cached_tokens ?? 0;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function expectPromptCache(
  app: LiveApp,
  model: string,
  wire: CacheWire,
): Promise<void> {
  await cachedTokens(app, model, wire);

  let cached = 0;

  for (let attempt = 0; attempt < 6 && cached === 0; attempt++) {
    if (attempt > 0) await sleep(3000);

    cached = await cachedTokens(app, model, wire);
  }

  expect(cached, `${model} reported no cached tokens on ${wire}`).toBeGreaterThan(0);
}
