import type { AmazonBedrockProviderSettings } from '@ai-sdk/amazon-bedrock';
import { createBedrockMantle } from '@ai-sdk/amazon-bedrock/mantle';
import { convertUint8ArrayToBase64 } from '@ai-sdk/provider-utils';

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
import { baseModelId } from './regions.js';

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
    const modelId = baseModelId(count.modelId);
    if (!modelId.startsWith('anthropic.claude')) {
      throw new Error(`Bedrock has no token counter for ${count.modelId}.`);
    }

    const runtime = modelConnection(args.languageModel(count.modelId));
    const invokeBody = {
      anthropic_version: 'bedrock-2023-05-31',
      max_tokens: typeof count.body.max_tokens === 'number' ? count.body.max_tokens : 1,
      ...countFields(count.body, ['messages', 'system', 'tools', 'tool_choice', 'thinking']),
    };

    const encodedBody = convertUint8ArrayToBase64(
      new TextEncoder().encode(JSON.stringify(invokeBody)),
    );

    try {
      const result = await postCount({
        connection: runtime,
        url: `${runtime.baseUrl?.()}/model/${encodeURIComponent(modelId)}/count-tokens`,
        headers: await connectionHeaders(runtime, {}),
        body: { input: { invokeModel: { body: encodedBody } } },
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

    const connection = modelConnection(mantle.chat(modelId));

    return countAnthropicTokens({
      connection,
      url: connection.url!({ path: '/messages/count_tokens', modelId }),
      count: { ...count, modelId },
    });
  };
}
