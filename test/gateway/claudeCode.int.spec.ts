import type { LanguageModelV4CallOptions } from '@ai-sdk/provider';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../../packages/gateway/src/app.js';
import { CallCredentialError } from '../../packages/gateway/src/errors/gatewayError.js';
import { createGateway } from '../../packages/gateway/src/gateway.js';
import type { AfterOperationHookArgs, Hooks } from '../../packages/gateway/src/hooks.js';
import {
  buildProviderRegistry,
  type ProviderConfigMap,
  type ProviderRegistry,
} from '../../packages/gateway/src/providers/registry.js';
import { postJson } from '../__helpers/gateway/post-json.js';
import { finish, mockModel, mockUsage } from './mockModel.js';

function recordingModel(onCall: (options: LanguageModelV4CallOptions) => void = () => {}) {
  return mockModel({
    doGenerate: (options) => {
      onCall(options);

      return Promise.resolve({
        content: [{ type: 'text', text: 'ok' }],
        finishReason: finish('stop', 'end_turn'),
        usage: mockUsage({
          inputTokens: { total: 5, noCache: 5 },
          outputTokens: { total: 2, text: 2 },
        }),
        warnings: [],
      });
    },
  });
}

function mockRegistry(names: string[], model = recordingModel()) {
  return Object.fromEntries(
    names.map((name) => [name, { languageModel: () => model }]),
  ) as unknown as ProviderRegistry;
}

const claudeCodeBody = {
  model: 'claude-haiku-4-5',
  max_tokens: 64,
  messages: [{ role: 'user', content: 'hi' }],
  metadata: { user_id: 'user_abc_account_def_session_123' },
};

function fetchReturning(responses: Array<{ status: number; body: unknown }>) {
  const calls: Array<{ url: string; body: unknown; headers: Headers }> = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const text = await request.text();

    calls.push({
      url: request.url,
      body: text ? JSON.parse(text) : undefined,
      headers: request.headers,
    });

    const next = responses.shift() ?? { status: 500, body: {} };

    return Response.json(next.body, { status: next.status });
  });

  return { fetch, calls };
}

function realRegistry(config: Record<string, unknown>) {
  return buildProviderRegistry(config as ProviderConfigMap);
}

describe('Claude Code startup requests', () => {
  it('accepts a bare claude-* model and reports the resolved ID to hooks', async () => {
    const seen: AfterOperationHookArgs[] = [];
    const app = createApp({
      registry: mockRegistry(['anthropic']),
      hooks: { afterOperation: [(args) => void seen.push(args)] },
    });

    const { status } = await postJson(app, '/v1/messages', claudeCodeBody);

    expect(status).toBe(200);
    expect(seen[0]).toMatchObject({ model: 'anthropic/claude-haiku-4-5', provider: 'anthropic' });
  });

  it('routes a bare model through the gateway aliases', async () => {
    const seen: AfterOperationHookArgs[] = [];
    const gateway = createGateway({
      providers: {
        bedrock: { region: 'us-east-1', apiKey: 'test' },
        anthropic: { apiKey: 'sk-ant-test' },
      },
      aliases: { 'claude-haiku-4-5': 'bedrock/anthropic.claude-haiku-4-5-20251001-v1:0' },
      hooks: {
        beforeUpstream: [
          () => {
            throw new Error('stop before upstream');
          },
        ],
        afterError: [(args) => void seen.push(args as unknown as AfterOperationHookArgs)],
      },
    });

    await gateway.handler(
      new Request('http://localhost/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(claudeCodeBody),
      }),
    );

    expect(seen[0]).toMatchObject({
      model: 'bedrock/anthropic.claude-haiku-4-5-20251001-v1:0',
      provider: 'bedrock',
    });
  });

  it('names ai.routers when a bare model has no mapping', async () => {
    const app = createApp({ registry: mockRegistry(['openai']) });

    const { status, body } = await postJson(app, '/v1/messages', claudeCodeBody);

    expect(status).toBe(400);
    expect(JSON.stringify(body)).toContain('ai.routers');
  });

  it('applies the alias on other model routes too', async () => {
    const seen: AfterOperationHookArgs[] = [];
    const app = createApp({
      registry: mockRegistry(['anthropic']),
      hooks: { afterOperation: [(args) => void seen.push(args)] },
    });

    const { status } = await postJson(app, '/v1/chat/completions', {
      model: 'claude-haiku-4-5',
      messages: [{ role: 'user', content: 'hi' }],
    });

    expect(status).toBe(200);
    expect(seen[0]).toMatchObject({ model: 'anthropic/claude-haiku-4-5' });
  });
});

describe('aliases on /v1/chat/completions', () => {
  it('gives an alias to a Vertex Claude model the same cache options as its full ID', async () => {
    const seen: unknown[] = [];
    const app = createApp({
      registry: mockRegistry(
        ['vertex'],
        recordingModel((o) => seen.push(o.providerOptions)),
      ),
      aliases: { vclaude: 'vertex/claude-fable-5' },
    });

    const request = (model: string) => ({
      model,
      messages: [{ role: 'user', content: 'hi' }],
      prompt_cache_key: 'session-1',
    });

    await postJson(app, '/v1/chat/completions', request('vertex/claude-fable-5'));
    await postJson(app, '/v1/chat/completions', request('vclaude'));

    expect(seen).toHaveLength(2);
    expect(seen[1]).toEqual(seen[0]);
  });
});

describe('metadata.user_id', () => {
  it('carries user_id as clientUserId on every hook after parsing', async () => {
    const phases: Record<string, unknown> = {};
    const record = (phase: string) => (args: { clientUserId?: string }) =>
      void (phases[phase] = args.clientUserId);

    const hooks: Hooks = {
      beforeUpstream: [record('beforeUpstream')],
      afterUpstream: [record('afterUpstream')],
      afterOperation: [record('afterOperation')],
    };

    const app = createApp({ registry: mockRegistry(['anthropic']), hooks });

    const { status } = await postJson(app, '/v1/messages', claudeCodeBody);

    expect(status).toBe(200);
    expect(phases).toEqual({
      beforeUpstream: 'user_abc_account_def_session_123',
      afterUpstream: 'user_abc_account_def_session_123',
      afterOperation: 'user_abc_account_def_session_123',
    });
  });

  it.each(['anthropic', 'anthropic-aws'])(
    'forwards user_id to %s as metadata.userId',
    async (name) => {
      let options: LanguageModelV4CallOptions | undefined;
      const app = createApp({
        registry: mockRegistry(
          [name],
          recordingModel((o) => (options = o)),
        ),
      });

      const { status } = await postJson(app, '/v1/messages', {
        ...claudeCodeBody,
        model: `${name}/claude-haiku-4-5`,
      });

      expect(status).toBe(200);
      expect(options?.providerOptions?.anthropic).toMatchObject({
        metadata: { userId: 'user_abc_account_def_session_123' },
      });
    },
  );

  it('refuses a user_id longer than 256 characters before any upstream call', async () => {
    let calls = 0;
    const app = createApp({
      registry: mockRegistry(
        ['anthropic'],
        recordingModel(() => calls++),
      ),
    });

    const { status, body } = await postJson(app, '/v1/messages', {
      ...claudeCodeBody,
      metadata: { user_id: 'x'.repeat(257) },
    });

    expect(status).toBe(400);
    expect(body).toMatchObject({ type: 'error', error: { type: 'invalid_request_error' } });
    expect(calls).toBe(0);
  });

  it('does not forward user_id to other providers', async () => {
    let options: LanguageModelV4CallOptions | undefined;
    const app = createApp({
      registry: mockRegistry(
        ['bedrock'],
        recordingModel((o) => (options = o)),
      ),
    });

    const { status } = await postJson(app, '/v1/messages', {
      ...claudeCodeBody,
      model: 'bedrock/anthropic.claude-haiku-4-5-20251001-v1:0',
    });

    expect(status).toBe(200);
    expect(JSON.stringify(options?.providerOptions ?? {})).not.toContain('user_abc');
  });
});

describe('POST /v1/messages/count_tokens', () => {
  const countBody = {
    model: 'claude-haiku-4-5',
    messages: [{ role: 'user', content: 'hello there' }],
    system: 'be brief',
    tools: [{ name: 'Read', input_schema: { type: 'object' } }],
  };

  it("uses Anthropic's counter with the provider key, and needs no max_tokens", async () => {
    const { fetch, calls } = fetchReturning([{ status: 200, body: { input_tokens: 42 } }]);
    const app = createApp({
      registry: realRegistry({
        anthropic: { apiKey: 'sk-ant-count', baseURL: 'https://anthropic.test/v1', fetch },
      }),
    });

    const { status, body, headers } = await postJson(app, '/v1/messages/count_tokens', countBody, {
      'anthropic-beta': 'token-efficient-tools-2025-02-19',
    });

    expect(status).toBe(200);
    expect(body).toEqual({ input_tokens: 42 });
    expect(headers.get('x-frogbot-token-count')).toBeNull();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://anthropic.test/v1/messages/count_tokens');
    expect(calls[0]?.headers.get('x-api-key')).toBe('sk-ant-count');
    expect(calls[0]?.headers.get('anthropic-beta')).toBe('token-efficient-tools-2025-02-19');
    expect(calls[0]?.body).toEqual({
      model: 'claude-haiku-4-5',
      messages: countBody.messages,
      system: countBody.system,
      tools: countBody.tools,
    });
  });

  it.each([
    'bedrock/us.anthropic.claude-haiku-4-5-20251001-v1:0',
    'bedrock/in.anthropic.claude-haiku-4-5-20251001-v1:0',
  ])('uses Bedrock CountTokens with the base model ID for %s', async (model) => {
    const { fetch, calls } = fetchReturning([{ status: 200, body: { inputTokens: 17 } }]);
    const app = createApp({
      registry: realRegistry({ bedrock: { region: 'us-east-1', apiKey: 'bedrock-key', fetch } }),
    });

    const { status, body } = await postJson(app, '/v1/messages/count_tokens', {
      ...countBody,
      model,
    });

    expect(status).toBe(200);
    expect(body).toEqual({ input_tokens: 17 });
    expect(calls[0]?.url).toBe(
      'https://bedrock-runtime.us-east-1.amazonaws.com/model/anthropic.claude-haiku-4-5-20251001-v1%3A0/count-tokens',
    );

    const sent = calls[0]?.body as { input: { invokeModel: { body: string } } };

    expect(JSON.parse(Buffer.from(sent.input.invokeModel.body, 'base64').toString())).toMatchObject(
      {
        anthropic_version: 'bedrock-2023-05-31',
        messages: countBody.messages,
        system: countBody.system,
      },
    );
  });

  it('falls back to bedrock-mantle count_tokens when CountTokens refuses the model', async () => {
    const { fetch, calls } = fetchReturning([
      { status: 400, body: { message: 'The provided model does not support counting tokens.' } },
      { status: 200, body: { input_tokens: 23 } },
    ]);

    const app = createApp({
      registry: realRegistry({ bedrock: { region: 'us-west-2', apiKey: 'bedrock-key', fetch } }),
    });

    const { status, body } = await postJson(app, '/v1/messages/count_tokens', {
      ...countBody,
      model: 'bedrock/anthropic.claude-haiku-4-5-20251001-v1:0',
    });

    expect(status).toBe(200);
    expect(body).toEqual({ input_tokens: 23 });
    expect(calls[1]?.url).toBe(
      'https://bedrock-mantle.us-west-2.api.aws/anthropic/v1/messages/count_tokens',
    );
    expect(calls[1]?.body).toMatchObject({ model: 'anthropic.claude-haiku-4-5-20251001-v1:0' });
  });

  it('estimates without a provider counter, skipping base64 data, and says so', async () => {
    const app = createApp({ registry: mockRegistry(['openai']) });
    const image = 'A'.repeat(400_000);

    const { status, body, headers } = await postJson(app, '/v1/messages/count_tokens', {
      model: 'openai/gpt-6-sol',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'x'.repeat(400) },
            { type: 'image', source: { type: 'base64', media_type: 'image/png', data: image } },
          ],
        },
      ],
    });

    expect(status).toBe(200);
    expect(headers.get('x-frogbot-token-count')).toBe('estimate');

    const tokens = (body as { input_tokens: number }).input_tokens;

    expect(tokens).toBeGreaterThanOrEqual(1_700);
    expect(tokens).toBeLessThan(2_500);
  });

  it('estimates one token per character for scripts other than Latin', async () => {
    const app = createApp({ registry: mockRegistry(['openai']) });

    const { status, body } = await postJson(app, '/v1/messages/count_tokens', {
      model: 'openai/gpt-6-sol',
      messages: [{ role: 'user', content: '你'.repeat(400) }],
    });

    expect(status).toBe(200);
    expect((body as { input_tokens: number }).input_tokens).toBeGreaterThanOrEqual(400);
  });

  it('estimates when the provider counter fails', async () => {
    const { fetch } = fetchReturning([{ status: 529, body: { type: 'error' } }]);
    const app = createApp({
      registry: realRegistry({
        anthropic: { apiKey: 'k', baseURL: 'https://anthropic.test/v1', fetch },
      }),
    });

    const { status, headers } = await postJson(app, '/v1/messages/count_tokens', countBody);

    expect(status).toBe(200);
    expect(headers.get('x-frogbot-token-count')).toBe('estimate');
  });

  it('answers a credential error like /v1/messages does, not with an estimate', async () => {
    const { fetch, calls } = fetchReturning([]);
    const app = createApp({
      registry: realRegistry({
        anthropic: {
          apiKey: 'sk-ant-app',
          baseURL: 'https://anthropic.test/v1',
          fetch,
          maxRetries: 0,
          credential: () => {
            throw new CallCredentialError('Reconnect Anthropic in Settings.');
          },
        },
      }),
    });

    const message = await postJson(app, '/v1/messages', claudeCodeBody);
    const count = await postJson(app, '/v1/messages/count_tokens', countBody);

    expect(calls).toHaveLength(0);
    expect(message.status).toBe(401);
    expect(count.status).toBe(401);
    expect(count.headers.get('x-frogbot-token-count')).toBeNull();
    expect(count.body).toMatchObject({ type: 'error' });
  });

  it('runs beforeOperation but no usage hooks, so no usage row or cost is recorded', async () => {
    const beforeOperation = vi.fn();
    const afterOperation = vi.fn();
    const beforeUpstream = vi.fn();
    const app = createApp({
      registry: mockRegistry(['openai']),
      hooks: {
        beforeOperation: [beforeOperation],
        afterOperation: [afterOperation],
        beforeUpstream: [beforeUpstream],
      },
    });

    const { status } = await postJson(app, '/v1/messages/count_tokens', {
      ...countBody,
      model: 'openai/gpt-6-sol',
    });

    expect(status).toBe(200);
    expect(beforeOperation).toHaveBeenCalledWith(
      expect.objectContaining({ phase: 'beforeOperation', operation: 'messages' }),
    );
    expect(afterOperation).not.toHaveBeenCalled();
    expect(beforeUpstream).not.toHaveBeenCalled();
  });

  it('honours a beforeOperation auth hook before calling the provider', async () => {
    const { fetch, calls } = fetchReturning([{ status: 200, body: { input_tokens: 42 } }]);
    const app = createApp({
      registry: realRegistry({
        anthropic: { apiKey: 'sk-ant-server', baseURL: 'https://anthropic.test/v1', fetch },
      }),
      hooks: {
        beforeOperation: [
          ({ request }) => {
            if (request?.headers.get('authorization') !== 'Bearer ok') {
              throw Object.assign(new Error('Unauthorized'), { status: 401 });
            }
          },
        ],
      },
    });

    const { status } = await postJson(app, '/v1/messages/count_tokens', countBody);

    expect(status).toBeGreaterThanOrEqual(400);
    expect(calls).toHaveLength(0);
  });

  it('signs Bedrock CountTokens with SigV4 when no API key is set', async () => {
    const { fetch, calls } = fetchReturning([{ status: 200, body: { inputTokens: 9 } }]);
    const app = createApp({
      registry: realRegistry({
        bedrock: {
          region: 'us-east-1',
          accessKeyId: 'AKIDEXAMPLE',
          secretAccessKey: 'secret',
          fetch,
        },
      }),
    });

    const { body } = await postJson(app, '/v1/messages/count_tokens', {
      ...countBody,
      model: 'bedrock/us.anthropic.claude-haiku-4-5-20251001-v1:0',
    });

    expect(body).toEqual({ input_tokens: 9 });
    expect(calls[0]?.headers.get('authorization')).toMatch(/^AWS4-HMAC-SHA256/);
  });

  it('answers errors in the Anthropic format', async () => {
    const app = createApp({ registry: mockRegistry(['anthropic']) });

    const { status, body } = await postJson(app, '/v1/messages/count_tokens', {
      model: 'claude-haiku-4-5',
    });

    expect(status).toBe(400);
    expect(body).toMatchObject({ type: 'error', error: { type: 'invalid_request_error' } });
  });

  it('is a selectively mountable route', () => {
    const gateway = createGateway({ providers: { openai: { apiKey: 'sk-test' } } });

    expect(gateway.routes['/messages/count_tokens']).toBeDefined();
  });
});
