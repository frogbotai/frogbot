import type { ModelMessage } from 'ai';
import type { FrogBot } from 'frogbot';
import { databaseMemory } from 'frogbot/memory';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createMemoryHarness } from '../memory/runtime.js';
import { chatModel, chatPort } from '../memory/shared.js';

type Body = Record<string, unknown>;

type Block = Record<string, unknown>;

type Message = { role: string; content: Block[] };

const anthropicModel = 'anthropic/claude-haiku-4-5';
const bedrockModel = 'bedrock/anthropic.claude-haiku-4-5-20251001-v1:0';
const openaiModel = 'openai/gpt-5.4';
const togetherModel = 'togetherai/deepseek-ai/DeepSeek-V4.1-Flash';
const ephemeral = { type: 'ephemeral' };
const hour = { type: 'ephemeral', ttl: '1h' };
const cachePoint = { cachePoint: { type: 'default' } };

const agents = [
  { slug: 'anthropic', model: anthropicModel, instructions: 'Help the user.', memory: true },
  { slug: 'bedrock', model: bedrockModel, instructions: 'Help the user.', memory: true },
  { slug: 'plain', model: anthropicModel, instructions: 'Help the user.' },
  {
    slug: 'short',
    model: anthropicModel,
    instructions: 'Help the user.',
    promptCache: { ttl: '5m' },
  },
  { slug: 'plainBedrock', model: bedrockModel, instructions: 'Help the user.' },
  {
    slug: 'hour',
    model: anthropicModel,
    instructions: 'Help the user.',
    promptCache: { ttl: '1h' },
  },
  {
    slug: 'hourBedrock',
    model: bedrockModel,
    instructions: 'Help the user.',
    promptCache: { ttl: '1h' },
  },
  {
    slug: 'tooled',
    model: anthropicModel,
    instructions: 'Help the user.',
    tools: [
      {
        slug: 'count_records',
        description: 'Count records.',
        inputSchema: z.object({ collection: z.string(), limit: z.number() }),
        execute: () => ({ total: 2, by: { status: 1, a: 1 } }),
      },
    ],
  },
  { slug: 'openai', model: openaiModel, instructions: 'Help the user.' },
  { slug: 'together', model: togetherModel, instructions: 'Help the user.' },
  { slug: 'custom', model: chatModel, instructions: 'Help the user.' },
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

const openaiReply = {
  id: 'resp_1',
  object: 'response',
  created_at: 0,
  status: 'completed',
  model: 'gpt-5.4',
  output: [
    {
      type: 'message',
      id: 'msg_1',
      status: 'completed',
      role: 'assistant',
      content: [{ type: 'output_text', text: 'Done.', annotations: [] }],
    },
  ],
  usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
};

const completionReply = {
  id: 'chatcmpl_1',
  object: 'chat.completion',
  created: 0,
  model: 'chat',
  choices: [{ index: 0, message: { role: 'assistant', content: 'Done.' }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
};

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

function hourAfterShort(ttls: (string | undefined)[]): boolean {
  const short = ttls.findIndex((ttl) => ttl !== '1h');

  return short !== -1 && ttls.slice(short).includes('1h');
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
      openai: { apiKey: 'test-openai-key' },
      togetherai: { apiKey: 'test-together-key' },
    },
  });

  const originalFetch = globalThis.fetch;
  const upstream: Record<'anthropic' | 'bedrock' | 'openai' | 'together' | 'custom', Body[]> = {
    anthropic: [],
    bedrock: [],
    openai: [],
    together: [],
    custom: [],
  };

  let anthropicResponse: (step: number, body: Body) => Response;
  let bedrockResponse: (step: number) => Response;
  let frogbot: FrogBot;
  let user: Awaited<ReturnType<typeof harness.createUser>>;

  async function streamPlain(messages: ModelMessage[]) {
    const result = await frogbot.agents.plain.aiAgent.stream({
      messages,
      options: { req: await frogbot.createRequest({ user }) },
    });

    await result.consumeStream();
  }

  async function chatTurn(slug: 'plain' | 'short', prompt: string) {
    const turn = (await frogbot.agents[slug].streamMessage({
      req: await frogbot.createRequest({ user }),
      prompt,
      clientTools: { kinds: [], approval: true },
    } as never)) as { persistence: Promise<void> };

    await turn.persistence;

    return sentWith(upstream.anthropic, prompt);
  }

  async function run(slug: 'anthropic' | 'bedrock') {
    await frogbot.agents[slug].generate({
      req: await frogbot.createRequest({ user }),
      prompt: 'Find the invoice note.',
    });

    return upstream[slug].filter((body) => !JSON.stringify(body).includes('a title generator'));
  }

  beforeAll(async () => {
    globalThis.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const provider = url.startsWith('https://api.anthropic.com/')
        ? 'anthropic'
        : url.includes('bedrock-runtime.')
          ? 'bedrock'
          : url.startsWith('https://api.openai.com/')
            ? 'openai'
            : url.startsWith('https://api.together.xyz/')
              ? 'together'
              : url.startsWith(`http://127.0.0.1:${chatPort}/`)
                ? 'custom'
                : undefined;

      if (!provider) return originalFetch(input, init);

      const step = upstream[provider].length;
      const body = JSON.parse(String(init?.body)) as Body;

      upstream[provider].push(body);

      if (provider === 'bedrock') return bedrockResponse(step);

      if (provider === 'openai') return Response.json(openaiReply);

      if (provider === 'together' || provider === 'custom') return Response.json(completionReply);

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
    for (const key of Object.keys(upstream) as (keyof typeof upstream)[]) upstream[key] = [];

    anthropicResponse = (step) => Response.json(anthropicReply(step));
    bedrockResponse = (step) => Response.json(bedrockReply(step));
  });

  it('marks the system prompt and the last message for Anthropic on every step', async () => {
    const requests = await run('anthropic');

    expect(requests).toHaveLength(2);

    for (const request of requests) {
      const system = request.system as Block[];
      const messages = request.messages as Message[];

      expect(system[0]?.cache_control).toEqual(ephemeral);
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

      expect(system[1]).toEqual(cachePoint);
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

  it('only appends to a tool turn when the next message reloads it from the database', async () => {
    const req = await frogbot.createRequest({ user });
    const call = { type: 'tool_use', id: 'call-1', name: 'count_records' };

    anthropicResponse = (_, body) =>
      Response.json(
        JSON.stringify(body.messages).includes('tool_result')
          ? anthropicReply(1)
          : { ...anthropicReply(0), content: [{ ...call, input: { collection: 'a', limit: 3 } }] },
      );

    await frogbot.agents.tooled.generate({ req, prompt: 'Count the newts.' });

    const { docs } = await frogbot.find({
      collection: 'chats',
      sort: '-createdAt',
      limit: 1,
      overrideAccess: true,
    });

    await frogbot.agents.tooled.generate({ req, prompt: 'And the toads?', chatId: docs[0].id });

    const previous = withoutMarkers(sentWith(upstream.anthropic, 'tool_result').messages);
    const next = withoutMarkers(sentWith(upstream.anthropic, 'And the toads?').messages);

    expect(JSON.stringify(previous)).toContain('"limit":3');
    expect(JSON.stringify(next).startsWith(JSON.stringify(previous).slice(0, -1))).toBe(true);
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

    expect(system[0]?.cache_control).toEqual(ephemeral);
    expect(messages.at(-1)?.content.at(-1)?.cache_control).toEqual(ephemeral);
  });

  it('keeps the cache for an hour on chat turns, where a person paces the run', async () => {
    const request = await chatTurn('plain', 'Why do toads sing?');
    const system = request.system as Block[];
    const messages = request.messages as Message[];

    expect(cacheControls(system)).toEqual([hour]);
    expect(messages.at(-1)?.content.at(-1)?.cache_control).toEqual(hour);
  });

  it('keeps the 5-minute cache on one-off runs', async () => {
    const requests = await run('anthropic');

    expect(requests.flatMap(anthropicBreakpoints)).not.toContainEqual(hour);
    expect(anthropicBreakpoints(requests[0])).toEqual([ephemeral, ephemeral]);
  });

  it("uses the agent's promptCache.ttl over the chat turn's hour", async () => {
    const request = await chatTurn('short', 'Why do newts sing?');

    expect(anthropicBreakpoints(request)).toEqual([ephemeral, ephemeral]);
  });

  it("fits its breakpoints within Bedrock's four around three of the caller's", async () => {
    const marked = (text: string) => ({
      role: 'user' as const,
      content: text,
      providerOptions: { bedrock: { cachePoint: { type: 'default' } } },
    });

    const reply = { role: 'assistant' as const, content: 'Read.' };

    bedrockResponse = () => Response.json(bedrockReply(1));

    await frogbot.agents.plainBedrock.aiAgent.generate({
      messages: [
        marked('Doc one.'),
        reply,
        marked('Doc two.'),
        reply,
        marked('Doc three.'),
        reply,
        { role: 'user', content: 'Summarize them.' },
      ],
      options: { req: await frogbot.createRequest({ user }) },
    });

    const request = sentWith(upstream.bedrock, 'Summarize them.');
    const system = request.system as Block[];
    const messages = request.messages as Message[];

    expect(
      cachePoints(system) +
        messages.reduce((count, { content }) => count + cachePoints(content), 0),
    ).toBe(4);
    expect(cachePoints(system)).toBe(0);
    expect(messages.at(-1)?.content.at(-1)).toEqual(cachePoint);
  });

  it("drops the system marker, not the newest message's, past three Anthropic caller markers", async () => {
    const marked = (text: string) => ({
      role: 'user' as const,
      content: [
        {
          type: 'text' as const,
          text,
          providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } },
        },
      ],
    });

    const reply = { role: 'assistant' as const, content: 'Read.' };

    await streamPlain([
      marked('Doc one.'),
      reply,
      marked('Doc two.'),
      reply,
      marked('Doc three.'),
      reply,
      { role: 'user', content: 'Summarize them.' },
    ]);

    const request = sentWith(upstream.anthropic, 'Summarize them.');
    const messages = request.messages as Message[];

    expect(anthropicBreakpoints(request)).toHaveLength(4);
    expect(cacheControls(request.system as Block[])).toHaveLength(0);
    expect(messages.at(-1)?.content.at(-1)?.cache_control).toEqual(ephemeral);
  });

  it('sends a prompt cache key to OpenAI and to no OpenAI-compatible provider', async () => {
    const req = await frogbot.createRequest({ user });

    await frogbot.agents.openai.generate({ req, prompt: 'Why do frogs sing?' });
    await frogbot.agents.together.generate({ req, prompt: 'Why do frogs sing?' });
    await frogbot.agents.custom.generate({ req, prompt: 'Why do frogs sing?' });

    const openai = upstream.openai.find((body) => JSON.stringify(body.input).includes('frogs'));
    const others = [sentWith(upstream.together, 'Why'), sentWith(upstream.custom, 'Why')];

    expect(openai?.prompt_cache_key).toMatch(/^chat:/);

    for (const body of others) {
      expect(JSON.stringify(body)).not.toMatch(/prompt_?cache_?key/i);
    }
  });

  it("never puts the 1-hour base after the caller's 5-minute breakpoint on Anthropic", async () => {
    const result = await frogbot.agents.hour.aiAgent.stream({
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Long doc.',
              providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } },
            },
          ],
        },
        { role: 'assistant', content: 'Read.' },
        { role: 'user', content: 'Ordering check one.' },
      ],
      options: { req: await frogbot.createRequest({ user }) },
    });

    await result.consumeStream();

    const request = sentWith(upstream.anthropic, 'Ordering check one.');
    const ttls = anthropicBreakpoints(request).map(({ ttl }) => ttl as string | undefined);

    expect(ttls).toHaveLength(3);
    expect(ttls[0]).toBe('1h');
    expect(hourAfterShort(ttls)).toBe(false);
  });

  it("never puts the 1-hour base after the caller's 5-minute cachePoint on Bedrock", async () => {
    bedrockResponse = () => Response.json(bedrockReply(1));

    await frogbot.agents.hourBedrock.aiAgent.generate({
      messages: [
        {
          role: 'user',
          content: 'Long doc.',
          providerOptions: { bedrock: { cachePoint: { type: 'default' } } },
        },
        { role: 'assistant', content: 'Read.' },
        { role: 'user', content: 'Ordering check three.' },
      ],
      options: { req: await frogbot.createRequest({ user }) },
    });

    const request = sentWith(upstream.bedrock, 'Ordering check three.');
    const ttls = [
      ...(request.system as Block[]),
      ...(request.messages as Message[]).flatMap((m) => m.content),
    ]
      .filter((block) => 'cachePoint' in block)
      .map((block) => (block.cachePoint as { ttl?: string }).ttl);

    expect(ttls).toHaveLength(3);
    expect(hourAfterShort(ttls)).toBe(false);
  });

  it('counts a Bedrock caller marker on a message and on its last part as two', async () => {
    bedrockResponse = () => Response.json(bedrockReply(1));

    const both = (text: string) => ({
      role: 'user' as const,
      content: [
        {
          type: 'text' as const,
          text,
          providerOptions: { bedrock: { cachePoint: { type: 'default' } } },
        },
      ],
      providerOptions: { bedrock: { cachePoint: { type: 'default' } } },
    });

    const reply = { role: 'assistant' as const, content: 'Read.' };

    await frogbot.agents.plainBedrock.aiAgent.generate({
      messages: [
        both('Doc one.'),
        reply,
        both('Doc two.'),
        reply,
        { role: 'user', content: 'Count check.' },
      ],
      options: { req: await frogbot.createRequest({ user }) },
    });

    const request = sentWith(upstream.bedrock, 'Count check.');
    const messages = request.messages as Message[];

    expect(
      cachePoints(request.system as Block[]) +
        messages.reduce((count, { content }) => count + cachePoints(content), 0),
    ).toBe(4);
    expect(cachePoints(request.system as Block[])).toBe(0);
    expect(cachePoints(messages.at(-1)!.content)).toBe(0);
  });
});
