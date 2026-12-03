import type { ModelMessage } from 'ai';
import type { FrogBotInstance } from 'frogbot';
import { databaseMemory } from 'frogbot/memory';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createMemoryHarness } from '../memory/runtime.js';

type Body = Record<string, unknown>;

type Block = Record<string, unknown>;

type Message = { role: string; content: Block[] };

const anthropicModel = 'anthropic/claude-haiku-4-5';
const bedrockModel = 'bedrock/anthropic.claude-haiku-4-5-20251001-v1:0';
const ephemeral = { type: 'ephemeral' };
const cachePoint = { cachePoint: { type: 'default' } };

const agents = [
  { slug: 'anthropic', model: anthropicModel, instructions: 'Help the user.', memory: true },
  { slug: 'bedrock', model: bedrockModel, instructions: 'Help the user.', memory: true },
  { slug: 'plain', model: anthropicModel, instructions: 'Help the user.' },
] as never;

const search = { name: 'memory_search', input: { query: 'invoice' } };

const anthropicReply = (step: number, toolSteps = 1) => ({
  id: `msg_${step}`,
  type: 'message',
  role: 'assistant',
  model: 'claude-haiku-4-5',
  content:
    step < toolSteps
      ? [{ type: 'tool_use', id: `call-search-${step}`, ...search }]
      : [{ type: 'text', text: 'Done.' }],
  stop_reason: step < toolSteps ? 'tool_use' : 'end_turn',
  stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 5 },
});

const summary = [
  '## Objective',
  '- Continue the chat.',
  '',
  '## Important Context',
  '- (none)',
].join('\n');

const bedrockReply = (step: number) => ({
  output: {
    message: {
      role: 'assistant',
      content:
        step === 0
          ? [{ toolUse: { toolUseId: 'call-search', name: search.name, input: search.input } }]
          : [{ text: 'Done.' }],
    },
  },
  stopReason: step === 0 ? 'tool_use' : 'end_turn',
  usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
  metrics: { latencyMs: 1 },
});

function cacheControls(blocks: Block[]): unknown[] {
  return blocks.flatMap((block) => (block.cache_control ? [block.cache_control] : []));
}

function anthropicStream(): Response {
  const events = [
    {
      type: 'message_start',
      message: { ...anthropicReply(1), content: [], stop_reason: null },
    },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Done.' } },
    { type: 'content_block_stop', index: 0 },
    {
      type: 'message_delta',
      delta: { stop_reason: 'end_turn', stop_sequence: null },
      usage: { output_tokens: 5 },
    },
    { type: 'message_stop' },
  ];

  return new Response(
    events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''),
    { headers: { 'content-type': 'text/event-stream' } },
  );
}

function sentWith(requests: Body[], text: string): Body {
  const request = requests.find((body) => JSON.stringify(body.messages).includes(text));

  expect(request).toBeDefined();

  return request!;
}

function anthropicBreakpoints(request: Body): Record<string, unknown>[] {
  const system = (request.system as Block[] | undefined) ?? [];
  const messages = request.messages as Message[];

  return [...system, ...messages.flatMap(({ content }) => content)].flatMap((block) =>
    block.cache_control ? [block.cache_control as Record<string, unknown>] : [],
  );
}

function withoutMarkers(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutMarkers);

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== 'cache_control')
        .map(([key, entry]) => [key, withoutMarkers(entry)]),
    );
  }

  return value;
}

function cachePoints(blocks: Block[]): number {
  return blocks.filter((block) => 'cachePoint' in block).length;
}

describe('agent prompt cache markers', () => {
  const harness = createMemoryHarness({
    agents,
    memory: databaseMemory,
    providers: {
      anthropic: { apiKey: 'test-anthropic-key' },
      bedrock: { region: 'us-east-1', accessKeyId: 'test', secretAccessKey: 'test' },
    },
  });

  const originalFetch = globalThis.fetch;
  const upstream: { anthropic: Body[]; bedrock: Body[] } = { anthropic: [], bedrock: [] };
  let anthropicResponse: (step: number, body: Body) => Response;
  let frogbot: FrogBotInstance;
  let user: Awaited<ReturnType<typeof harness.createUser>>;

  async function streamPlain(messages: ModelMessage[]) {
    const result = await frogbot.agents.plain.aiAgent.stream({
      messages,
      options: { req: await frogbot.createRequest({ user }) },
    });

    await result.consumeStream();
  }

  async function run(slug: 'anthropic' | 'bedrock') {
    await frogbot.agents[slug].generate({
      req: await frogbot.createRequest({ user }),
      prompt: 'Find the invoice note.',
    });

    return upstream[slug];
  }

  beforeAll(async () => {
    globalThis.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const provider = url.startsWith('https://api.anthropic.com/')
        ? 'anthropic'
        : url.includes('bedrock-runtime.')
          ? 'bedrock'
          : undefined;

      if (!provider) return originalFetch(input, init);

      const step = upstream[provider].length;
      const body = JSON.parse(String(init?.body)) as Body;

      upstream[provider].push(body);

      if (provider === 'bedrock') return Response.json(bedrockReply(step));

      return body.stream === true ? anthropicStream() : anthropicResponse(step, body);
    };

    frogbot = await harness.boot();
    user = await harness.createUser('cache@frogbot.local');
  });

  afterAll(async () => {
    globalThis.fetch = originalFetch;
    await harness.close();
  });

  beforeEach(() => {
    upstream.anthropic = [];
    upstream.bedrock = [];
    anthropicResponse = (step) => Response.json(anthropicReply(step));
  });

  it('marks the system prompt and the last message for Anthropic on every step', async () => {
    const requests = await run('anthropic');

    expect(requests).toHaveLength(2);

    for (const request of requests) {
      const system = request.system as Block[];
      const messages = request.messages as Message[];

      expect(system.at(-1)?.cache_control).toEqual(ephemeral);
      expect(cacheControls(system)).toHaveLength(1);
      expect(cacheControls(messages.at(-1)!.content.slice(-1))).toEqual([ephemeral]);
      expect(messages.flatMap(({ content }) => cacheControls(content))).toHaveLength(1);
    }

    const toolStep = requests[1].messages as Message[];

    expect(toolStep.at(-1)?.content.at(-1)?.type).toBe('tool_result');
  });

  it('marks the system prompt and the last message for Bedrock on every step', async () => {
    const requests = await run('bedrock');

    expect(requests).toHaveLength(2);

    for (const request of requests) {
      const system = request.system as Block[];
      const messages = request.messages as Message[];

      expect(system.at(-1)).toEqual(cachePoint);
      expect(cachePoints(system)).toBe(1);
      expect(messages.at(-1)?.content.at(-1)).toEqual(cachePoint);
      expect(messages.reduce((count, { content }) => count + cachePoints(content), 0)).toBe(1);
    }

    const toolStep = requests[1].messages as Message[];

    expect(toolStep.at(-1)?.content.some((block) => 'toolResult' in block)).toBe(true);
  });

  it('sends the recalled memories once per request, so each step only appends', async () => {
    await frogbot.memory.save({
      scope: 'agent',
      agent: 'anthropic',
      text: 'Acme invoices are net 30.',
    });

    anthropicResponse = (step) => Response.json(anthropicReply(step, 2));

    await frogbot.agents.anthropic.generate({
      req: await frogbot.createRequest({ user }),
      prompt: 'When are Acme invoices due?',
    });

    const requests = upstream.anthropic.filter((body) =>
      JSON.stringify(body.system).includes('Help the user.'),
    );

    expect(requests).toHaveLength(3);

    for (const request of requests) {
      expect(JSON.stringify(request.messages).split('Acme invoices are net 30.')).toHaveLength(2);
    }

    for (let index = 1; index < requests.length; index++) {
      const previous = withoutMarkers(requests[index - 1].messages) as unknown[];
      const next = withoutMarkers(requests[index].messages) as unknown[];

      expect(next.slice(0, previous.length)).toEqual(previous);
    }
  });

  it("never puts a 5-minute breakpoint ahead of the caller's 1-hour breakpoint", async () => {
    await streamPlain([
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'A long reference document.',
            providerOptions: { anthropic: { cacheControl: { type: 'ephemeral', ttl: '1h' } } },
          },
        ],
      },
      { role: 'assistant', content: 'Read.' },
      { role: 'user', content: 'Summarize it.' },
    ]);

    const ttls = anthropicBreakpoints(sentWith(upstream.anthropic, 'Summarize it.')).map(
      ({ ttl }) => ttl ?? '5m',
    );

    expect(ttls).toContain('1h');
    expect(ttls.slice(0, ttls.lastIndexOf('1h'))).not.toContain('5m');
    expect(ttls.at(-1)).toBe('1h');
  });

  it('keeps the last-message breakpoint when the caller marked earlier parts', async () => {
    const marked = (text: string) => ({
      role: 'user' as const,
      content: [
        {
          type: 'text' as const,
          text,
          providerOptions: { unknown: { cache_control: { type: 'ephemeral' } } },
        },
      ],
    });

    const reply = (text: string) => ({ role: 'assistant' as const, content: text });

    await streamPlain([
      marked('Doc one.'),
      reply('Read.'),
      marked('Doc two.'),
      reply('Read.'),
      marked('Doc three.'),
      reply('Read.'),
      { role: 'user', content: 'Summarize them.' },
    ]);

    const request = sentWith(upstream.anthropic, 'Summarize them.');
    const messages = request.messages as Message[];

    expect(anthropicBreakpoints(request)).toHaveLength(2);
    expect(messages.at(-1)?.content.at(-1)?.cache_control).toEqual(ephemeral);
  });

  it('marks the last message on the retry after a "prompt is too long" rejection', async () => {
    const req = await frogbot.createRequest({ user });

    await frogbot.agents.anthropic.generate({ req, prompt: 'Why do frogs sing?' });

    const { docs } = await frogbot.find({
      collection: 'chats',
      sort: '-createdAt',
      limit: 1,
      overrideAccess: true,
    });

    upstream.anthropic = [];

    anthropicResponse = (step, body) => {
      if (step === 0) {
        return Response.json(
          {
            type: 'error',
            error: {
              type: 'invalid_request_error',
              message: 'prompt is too long: 210000 tokens > 200000 maximum',
            },
          },
          { status: 400 },
        );
      }

      if (JSON.stringify(body.messages).includes('<template>')) {
        return Response.json({
          ...anthropicReply(1),
          id: 'msg_summary',
          content: [{ type: 'text', text: summary }],
        });
      }

      return Response.json(anthropicReply(1));
    };

    await frogbot.agents.anthropic.generate({
      req,
      prompt: 'When do they sing?',
      chatId: docs[0].id,
    });

    const calls = upstream.anthropic.filter(
      (body) => !JSON.stringify(body.messages).includes('<template>'),
    );

    expect(calls).toHaveLength(2);

    const retry = calls[1];
    const system = retry.system as Block[];
    const messages = retry.messages as Message[];

    expect(system.at(-1)?.cache_control).toEqual(ephemeral);
    expect(messages.at(-1)?.content.at(-1)?.cache_control).toEqual(ephemeral);
  });
});
