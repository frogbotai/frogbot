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
] as never;

const search = { name: 'memory_search', input: { query: 'invoice' } };

const anthropicReply = (step: number) => ({
  id: `msg_${step}`,
  type: 'message',
  role: 'assistant',
  model: 'claude-haiku-4-5',
  content:
    step === 0
      ? [{ type: 'tool_use', id: 'call-search', ...search }]
      : [{ type: 'text', text: 'Done.' }],
  stop_reason: step === 0 ? 'tool_use' : 'end_turn',
  stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 5 },
});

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
  let frogbot: FrogBotInstance;
  let user: Awaited<ReturnType<typeof harness.createUser>>;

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

      upstream[provider].push(JSON.parse(String(init?.body)) as Body);

      return Response.json(provider === 'anthropic' ? anthropicReply(step) : bedrockReply(step));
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
});
