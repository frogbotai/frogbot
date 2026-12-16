import { generateText } from 'ai';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createGateway } from '../../../../../packages/gateway/src/gateway.js';
import { createWireApp } from '../wireApp.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

async function chat(body: Record<string, unknown>) {
  const wire = createWireApp(['bedrock']);
  const response = await wire.app.request('http://localhost/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ stream: true, ...body }),
  });

  await response.text();

  return wire.requests[0]?.body as { inferenceConfig?: { maxTokens?: number } } | undefined;
}

describe('Bedrock default output limit on the wire', () => {
  it('fits a CJK prompt, which packs about a token per character, in the window', async () => {
    const prompt = '字'.repeat(150_000);
    const upstream = await chat({
      model: 'bedrock/us.anthropic.claude-haiku-4-5-20251001-v1:0',
      messages: [{ role: 'user', content: prompt }],
    });

    const maxTokens = upstream?.inferenceConfig?.maxTokens ?? 0;

    expect(150_000 + maxTokens).toBeLessThanOrEqual(200_000);
  });

  it('keeps reasoning_effort on a manual-thinking Claude within the model limit', async () => {
    const upstream = await chat({
      model: 'bedrock/us.anthropic.claude-haiku-4-5-20251001-v1:0',
      reasoning_effort: 'high',
      messages: [{ role: 'user', content: 'hi' }],
    });

    expect(upstream?.inferenceConfig?.maxTokens ?? 0).toBeLessThanOrEqual(64_000);
  });

  it('keeps the AI SDK reasoning option on a manual-thinking Claude within the model limit', async () => {
    const bodies: Record<string, unknown>[] = [];

    vi.stubGlobal('fetch', (_input: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);

      return Promise.resolve(new Response('{}', { status: 500 }));
    });

    const gateway = createGateway({
      providers: {
        bedrock: {
          region: 'us-east-1',
          credentialProvider: () => Promise.resolve({ accessKeyId: 't', secretAccessKey: 't' }),
        },
      },
      logger: { level: 'silent' },
    } as never);

    await generateText({
      model: gateway.chatModel('bedrock/us.anthropic.claude-haiku-4-5-20251001-v1:0'),
      prompt: 'hi',
      reasoning: 'high',
      maxRetries: 0,
    } as never).catch(() => undefined);

    const config = bodies[0]?.['inferenceConfig'] as { maxTokens?: number } | undefined;

    expect(config?.maxTokens ?? 0).toBeLessThanOrEqual(64_000);
  });

  it('fits a large text/plain document, which runs a few bytes a token, in the window', async () => {
    const words = Array.from({ length: 120_000 }, (_, i) => `w${(i * 7919) % 100_003}`).join(' ');
    const data = Buffer.from(words.slice(0, 600_000)).toString('base64');
    const upstream = await chat({
      model: 'bedrock/us.anthropic.claude-haiku-4-5-20251001-v1:0',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Summarize.' },
            {
              type: 'file',
              file: { file_data: `data:text/plain;base64,${data}`, filename: 'notes.txt' },
            },
          ],
        },
      ],
    });

    expect(150_000 + (upstream?.inferenceConfig?.maxTokens ?? 0)).toBeLessThanOrEqual(200_000);
  });
});
