import type { JSONValue } from 'ai';

import type { LanguageParams } from '../../../hooks.js';
import { createProviderOptions } from '../../../shared/providerOptions.js';
import { collectPassthroughParams } from '../../../utils/params.js';
import { type ResponsesRequest, responsesRequestSchema } from '../schema.js';

const HANDLED_PARAMS = new Set(Object.keys(responsesRequestSchema.shape));

export function toResponsesParams(
  body: ResponsesRequest,
  providerName: string,
): {
  params: LanguageParams;
  providerOptions: Record<string, Record<string, JSONValue>>;
} {
  const isOpenAI = providerName === 'openai';
  const effort = body.reasoning?.effort;

  const params: LanguageParams = {
    temperature: body.temperature ?? undefined,
    topP: body.top_p ?? undefined,
    topK: body.top_k ?? undefined,
    maxOutputTokens: body.max_output_tokens ?? undefined,
    stopSequences: body.stop ? [body.stop].flat() : undefined,
    presencePenalty: body.presence_penalty ?? undefined,
    frequencyPenalty: body.frequency_penalty ?? undefined,
    seed: body.seed ?? undefined,
  };

  const providerOptions = {
    ...createProviderOptions({
      providerName: 'unknown',
      options: {
        ...collectPassthroughParams(body, HANDLED_PARAMS),
        ...(!isOpenAI && effort != null && { reasoning_effort: effort }),
      },
    }),
    ...(isOpenAI && toOpenAIOptions(body)),
  };

  return { params, providerOptions };
}

function toOpenAIOptions(body: ResponsesRequest) {
  return createProviderOptions({
    providerName: 'openai',
    options: {
      previousResponseId: body.previous_response_id,
      user: body.user,
      metadata: body.metadata as JSONValue | undefined,
      store: body.store,
      parallelToolCalls: body.parallel_tool_calls,
      truncation: body.truncation,
      serviceTier: body.service_tier,
      include: body.include,
      promptCacheKey: body.prompt_cache_key,
      promptCacheRetention: body.prompt_cache_retention,
      safetyIdentifier: body.safety_identifier,
      maxToolCalls: body.max_tool_calls,
      reasoningEffort: body.reasoning?.effort,
      reasoningSummary: body.reasoning?.summary,
      textVerbosity: body.text?.verbosity,
      strictJsonSchema: body.text?.format?.strict,
    },
  });
}
