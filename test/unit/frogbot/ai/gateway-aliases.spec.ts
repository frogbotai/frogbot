import { describe, expect, it, vi } from 'vitest';

import type { FrogBot } from '../../../../packages/frogbot/src/frogbot.js';
import { createGatewayHandler } from '../../../../packages/frogbot/src/server/gateway.js';

function makeFrogBot({
  generate = () => true,
  routers = {},
}: {
  generate?: (args: { req: unknown; model: string }) => boolean;
  routers?: Record<string, { model: string }>;
} = {}) {
  const handler = vi.fn(() => Promise.resolve(Response.json({ input_tokens: 3 })));
  const authenticate = () => Promise.resolve({ user: { id: 'user-1' } });
  const payload = { authStrategies: [{ name: 'test', authenticate }] };
  const frogbot = {
    gateway: { handler, registry: { anthropic: { languageModel: () => ({}) } } },
    config: { ai: { routers, access: { generate } } },
    createRequest: vi.fn(() => Promise.resolve({ user: null, payload })),
  } as unknown as FrogBot;

  return { frogbot, handler };
}

function post(path: string, body: unknown) {
  return new Request(`http://localhost/api${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer user-token' },
    body: JSON.stringify(body),
  });
}

describe('FrogBot gateway mount and Claude Code model names', () => {
  it('checks access with the resolved ID for a bare claude-* model', async () => {
    const generate = vi.fn(() => true);
    const { frogbot } = makeFrogBot({ generate });

    const response = await createGatewayHandler(frogbot)(
      post('/v1/messages', { model: 'claude-haiku-4-5', max_tokens: 1, messages: [] }),
    );

    expect(response.status).toBe(200);
    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'anthropic/claude-haiku-4-5' }),
    );
  });

  it('checks access with the router target for an ai.routers slug', async () => {
    const generate = vi.fn(() => true);
    const { frogbot } = makeFrogBot({
      generate,
      routers: {
        'claude-haiku-4-5': { model: 'bedrock/anthropic.claude-haiku-4-5-20251001-v1:0' },
      },
    });

    await createGatewayHandler(frogbot)(
      post('/v1/messages', { model: 'claude-haiku-4-5', max_tokens: 1, messages: [] }),
    );

    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'bedrock/anthropic.claude-haiku-4-5-20251001-v1:0' }),
    );
  });

  it('runs access on count_tokens and answers its denial in the Anthropic format', async () => {
    const { frogbot, handler } = makeFrogBot({ generate: () => false });

    const response = await createGatewayHandler(frogbot)(
      post('/v1/messages/count_tokens', { model: 'claude-haiku-4-5', messages: [] }),
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      type: 'error',
      error: { type: 'permission_error' },
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it('answers a bad count_tokens body in the Anthropic format', async () => {
    const { frogbot } = makeFrogBot();

    const response = await createGatewayHandler(frogbot)(
      new Request('http://localhost/api/v1/messages/count_tokens', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer user-token' },
        body: '{',
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ type: 'error' });
  });
});
