import { createAmazonBedrock } from '@ai-sdk/amazon-bedrock';
import { expect, it } from 'vitest';

import type { AgentCallSettings } from '../../../../packages/frogbot/src/agents/callSettings.js';
import { agentCallSettings } from '../../../../packages/frogbot/src/agents/callSettings.js';
import { resolveModelReasoning } from '../../../../packages/frogbot/src/ai/reasoning.js';
import type { SanitizedAIConfig } from '../../../../packages/frogbot/src/ai/types.js';

const config = { providers: { bedrock: true }, routers: {} } as unknown as SanitizedAIConfig;
const model = 'bedrock/us.anthropic.claude-haiku-4-5-20251001-v1:0';

type RequestBody = Record<string, Record<string, unknown>>;

async function sendWithMaxReasoning(agent: AgentCallSettings): Promise<RequestBody> {
  let body: RequestBody = {};
  const provider = createAmazonBedrock({
    apiKey: 'test',
    region: 'us-east-1',
    fetch: (_input: RequestInfo | URL, init?: RequestInit) => {
      body = JSON.parse(String(init?.body)) as RequestBody;

      return Promise.resolve(
        Response.json({
          output: { message: { role: 'assistant', content: [{ text: 'ok' }] } },
          stopReason: 'end_turn',
          usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
          metrics: { latencyMs: 1 },
        }),
      );
    },
  });

  const max = resolveModelReasoning({ config, model }).find((v) => v.key === 'max')!;
  const settings = agentCallSettings({
    agent,
    config,
    model,
    providerOptions: max.providerOptions,
  });

  await provider.languageModel('us.anthropic.claude-haiku-4-5-20251001-v1:0').doGenerate({
    prompt: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }],
    maxOutputTokens: settings.maxOutputTokens,
    providerOptions: settings.providerOptions,
  });

  return body;
}

it("keeps a Bedrock request with a thinking budget within the picked model's output limit", async () => {
  const body = await sendWithMaxReasoning({ maxOutputTokens: 64_000 });

  expect(body.inferenceConfig?.maxTokens).toBeLessThanOrEqual(64_000);
});

it("keeps the picked thinking when the agent's options use the amazonBedrock key", async () => {
  const body = await sendWithMaxReasoning({
    maxOutputTokens: 64_000,
    providerOptions: { amazonBedrock: { additionalModelRequestFields: { top_k: 40 } } },
  });

  expect(body.additionalModelRequestFields).toEqual(
    expect.objectContaining({
      top_k: 40,
      thinking: expect.objectContaining({ type: 'enabled', budget_tokens: 32_000 }),
    }),
  );
});
