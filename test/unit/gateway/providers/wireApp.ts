import { vi } from 'vitest';

import { createApp } from '../../../../packages/gateway/src/app.js';
import { providers } from '../../../../packages/gateway/src/providers/registry.js';

export type UpstreamRequest = { url: string; body: Record<string, unknown> };

export type WireApp = {
  app: ReturnType<typeof createApp>;
  requests: UpstreamRequest[];
  /** The SDK warnings of every upstream call that finished, one array per call. */
  warnings: unknown[][];
};

const CONFIG = {
  apiKey: 'test',
  region: 'us-east-1',
  credentialProvider: () => Promise.resolve({ accessKeyId: 'test', secretAccessKey: 'test' }),
  project: 'test-project',
  location: 'global',
  googleAuthOptions: {
    authClient: { getAccessToken: () => Promise.resolve({ token: 'adc' }) },
  },
};

const sse = (events: object[]) =>
  events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');

const ANTHROPIC_STREAM = [
  'event: message_start',
  `data: ${JSON.stringify({
    type: 'message_start',
    message: { id: 'msg', model: 'claude', usage: { input_tokens: 1, output_tokens: 0 } },
  })}`,
  '',
  'event: message_delta',
  `data: ${JSON.stringify({
    type: 'message_delta',
    delta: { stop_reason: 'end_turn' },
    usage: { output_tokens: 1 },
  })}`,
  '',
  'event: message_stop',
  `data: ${JSON.stringify({ type: 'message_stop' })}`,
  '',
  '',
].join('\n');

const CHAT_STREAM = `${sse([
  {
    id: 'chat',
    created: 0,
    model: 'model',
    choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  },
])}data: [DONE]\n\n`;

function streamFor(url: string): string {
  if (url.endsWith('/messages') || url.includes(':streamRawPredict')) return ANTHROPIC_STREAM;
  if (url.endsWith('/chat/completions')) return CHAT_STREAM;

  return '';
}

/**
 * A gateway app over real SDK providers whose `fetch` records each upstream request and answers
 * with the smallest stream that finishes, so streamed requests reach the `afterUpstream` hook
 * with the SDK's warnings. Call `vi.unstubAllGlobals()` after each test.
 */
export function createWireApp(providerNames: readonly string[]): WireApp {
  const requests: UpstreamRequest[] = [];
  const warnings: unknown[][] = [];

  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);

    requests.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown> });

    return Promise.resolve(
      new Response(streamFor(url), {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      }),
    );
  });

  const registry = Object.fromEntries(
    providerNames.map((name) => {
      const definition = providers[name as keyof typeof providers] as {
        build: (config: Record<string, unknown>) => unknown;
      };

      return [name, definition.build(CONFIG)];
    }),
  );

  const app = createApp({
    registry: registry as Parameters<typeof createApp>[0]['registry'],
    logger: { level: 'silent' },
    hooks: {
      afterUpstream: [(args) => void warnings.push(args.warnings ?? [])],
    },
  });

  return { app, requests, warnings };
}
