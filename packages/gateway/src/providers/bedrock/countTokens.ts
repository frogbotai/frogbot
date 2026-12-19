import type { AmazonBedrockProviderSettings } from '@ai-sdk/amazon-bedrock';
import { createBedrockMantle } from '@ai-sdk/amazon-bedrock/mantle';

import { readEnv } from '../../shared/runtimeDetection.js';
import {
  connectionHeaders,
  countAnthropicTokens,
  countFields,
  CountTokensError,
  modelConnection,
  postCount,
  type TokenCounter,
} from '../countTokens.js';

const INFERENCE_PROFILE_PREFIX = /^(?:us|us-gov|eu|apac|jp|au|ca|global)\./;

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';

  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }

  return btoa(binary);
}

/**
 * Bedrock's counter for Claude models: `CountTokens` on `bedrock-runtime`, then Anthropic's
 * `count_tokens` on `bedrock-mantle` for models `CountTokens` refuses. Other models have no
 * counter, so the route estimates.
 */
export function bedrockTokenCounter(args: {
  settings: AmazonBedrockProviderSettings;
  languageModel: (modelId: string) => unknown;
}): TokenCounter {
  let mantle: ReturnType<typeof createBedrockMantle> | undefined;

  return async (count) => {
    const baseModelId = count.modelId.replace(INFERENCE_PROFILE_PREFIX, '');
    if (!baseModelId.startsWith('anthropic.claude')) {
      throw new Error(`Bedrock has no token counter for ${count.modelId}.`);
    }

    const runtime = modelConnection(args.languageModel(count.modelId));
    const invokeBody = {
      anthropic_version: 'bedrock-2023-05-31',
      max_tokens: typeof count.body.max_tokens === 'number' ? count.body.max_tokens : 1,
      ...countFields(count.body, ['messages', 'system', 'tools', 'tool_choice', 'thinking']),
    };

    try {
      const result = await postCount({
        connection: runtime,
        url: `${runtime.baseUrl?.()}/model/${encodeURIComponent(baseModelId)}/count-tokens`,
        headers: await connectionHeaders(runtime, {}),
        body: { input: { invokeModel: { body: toBase64(JSON.stringify(invokeBody)) } } },
        signal: count.signal,
      });

      if (typeof result.inputTokens === 'number') return result.inputTokens;

      throw new Error('CountTokens answered without inputTokens.');
    } catch (error) {
      if (!(error instanceof CountTokensError) || ![400, 404].includes(error.status)) throw error;
    }

    const region = args.settings.region ?? readEnv('AWS_REGION') ?? 'us-east-1';

    mantle ??= createBedrockMantle({
      ...args.settings,
      baseURL: `https://bedrock-mantle.${region}.api.aws/anthropic/v1`,
    });

    const connection = modelConnection(mantle.chat(baseModelId));

    return countAnthropicTokens({
      connection,
      url: connection.url!({ path: '/messages/count_tokens', modelId: baseModelId }),
      count: { ...count, modelId: baseModelId },
    });
  };
}
