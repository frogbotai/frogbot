import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { MockLanguageModelV4, MockProviderV4 } from 'ai/test';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../../../../packages/gateway/src/app.js';
import type { ProviderRegistry } from '../../../../packages/gateway/src/providers/registry.js';
import { firstCallOptions, mockDoStream, v4Usage } from './mockModels.js';

type Route = {
  name: string;
  path: string;
  body: Record<string, unknown>;
  responseFormat: Record<string, unknown>;
};

const schema = { type: 'object', properties: { rows: { type: 'array' } }, required: ['rows'] };
const messages = [{ role: 'user', content: 'hi' }];

const routes: Route[] = [
  {
    name: 'chat completions, json_object',
    path: '/v1/chat/completions',
    body: { messages, response_format: { type: 'json_object' } },
    responseFormat: { type: 'json' },
  },
  {
    name: 'chat completions, json_schema',
    path: '/v1/chat/completions',
    body: {
      messages,
      response_format: { type: 'json_schema', json_schema: { name: 'report', schema } },
    },
    responseFormat: { type: 'json', name: 'report', schema },
  },
  {
    name: 'responses',
    path: '/v1/responses',
    body: { input: 'hi', text: { format: { type: 'json_schema', name: 'report', schema } } },
    responseFormat: { type: 'json', name: 'report', schema },
  },
  {
    name: 'messages',
    path: '/v1/messages',
    body: {
      messages,
      max_tokens: 4096,
      output_config: { format: { type: 'json_schema', schema } },
    },
    responseFormat: { type: 'json', schema },
  },
];

const pieces = (text: string) => text.match(/[\s\S]{1,4}/g) ?? [];

const reply = JSON.stringify({
  rows: Array.from({ length: 60 }, (_, id) => ({ id, name: `Customer ${id}`, active: true })),
});

function textParts(text: string): LanguageModelV4StreamPart[] {
  return [
    { type: 'stream-start', warnings: [] },
    { type: 'text-start', id: 't' },
    ...pieces(text).map((delta) => ({ type: 'text-delta' as const, id: 't', delta })),
  ];
}

const ending: LanguageModelV4StreamPart[] = [
  { type: 'text-end', id: 't' },
  { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage: v4Usage(1, 1) },
];

function deltaText(frame: Record<string, any>): string | undefined {
  if (frame.type === 'response.output_text.delta') return frame.delta;
  if (frame.type === 'content_block_delta') return frame.delta.text;

  return frame.choices?.[0]?.delta.content;
}

async function stream({ path, body }: Route, parts: LanguageModelV4StreamPart[]) {
  const doStream = mockDoStream(parts);

  const app = createApp({
    registry: {
      openai: new MockProviderV4({
        languageModels: { mock: new MockLanguageModelV4({ doStream }) },
      }),
    } as unknown as ProviderRegistry,
  });

  const response = await app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'openai/mock', stream: true, ...body }),
  });

  const parse = vi.spyOn(JSON, 'parse');
  const transcript = await response.text();
  const parsedCharacters = parse.mock.calls.reduce((total, [text]) => total + text.length, 0);

  parse.mockRestore();

  const deltas = [...transcript.matchAll(/^data: (\{.*\})$/gm)]
    .map(([, data]) => deltaText(JSON.parse(data)))
    .filter((text) => !!text);

  return { deltas, parsedCharacters, options: firstCallOptions(doStream) };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each(routes)('streamed JSON replies: $name', (route) => {
  it('does not parse the reply again on every delta', async () => {
    const { deltas, parsedCharacters, options } = await stream(route, [
      ...textParts(reply),
      ...ending,
    ]);

    expect(deltas.join('')).toBe(reply);
    expect(parsedCharacters).toBeLessThanOrEqual(reply.length * 2);
    expect(options.responseFormat).toEqual(route.responseFormat);
  });

  it('streams a reply that is not JSON as it arrives', async () => {
    const prose = 'Sorry, I cannot answer that as JSON.';
    const { deltas } = await stream(route, [...textParts(prose), ...ending]);

    expect(deltas).toEqual(pieces(prose));
  });

  it('keeps the text sent before a provider error', async () => {
    const { deltas } = await stream(route, [
      ...textParts('{"rows":'),
      { type: 'error', error: new Error('overloaded') },
    ]);

    expect(deltas.join('')).toBe('{"rows":');
  });
});
