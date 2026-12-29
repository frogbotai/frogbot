import { createXai, type XaiProvider, type XaiProviderSettings } from '@ai-sdk/xai';

import { apiKeyProvider } from '../apiKeyProvider.js';

type GenerateResult = {
  finishReason: { unified: string; raw?: string };
  response?: { body?: unknown };
};

export function fixIncompleteFinishReason<
  M extends { doGenerate: (options: never) => PromiseLike<GenerateResult> },
>(model: M): M {
  return new Proxy(model, {
    get(target, prop, receiver) {
      if (prop !== 'doGenerate') return Reflect.get(target, prop, receiver);

      return async (options: Parameters<M['doGenerate']>[0]) => {
        const result = await target.doGenerate(options);
        if (result.finishReason.raw !== 'incomplete') return result;
        const reason = (result.response?.body as { incomplete_details?: { reason?: unknown } })
          ?.incomplete_details?.reason;

        const unified =
          reason === 'max_output_tokens'
            ? 'length'
            : reason === 'content_filter'
              ? 'content-filter'
              : undefined;

        return unified ? { ...result, finishReason: { ...result.finishReason, unified } } : result;
      };
    },
  });
}

function createXaiProvider(settings?: XaiProviderSettings): XaiProvider {
  const xai = createXai(settings);
  const languageModel: XaiProvider['languageModel'] = (modelId) =>
    fixIncompleteFinishReason(xai.languageModel(modelId));

  const provider = ((modelId: Parameters<XaiProvider['languageModel']>[0]) =>
    languageModel(modelId)) as XaiProvider;

  return Object.assign(provider, xai, {
    languageModel,
    responses: languageModel,
  });
}

export const xaiProvider = apiKeyProvider(createXaiProvider, 'XAI_API_KEY', 'XAI_BASE_URL');
