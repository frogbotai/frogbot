import { type Gateway, toTranscriptionLanguageOptions } from '@frogbotai/gateway';
import { transcribe as aiTranscribe } from 'ai';

import type { Logger } from '../../frogbot.js';
import type { FrogBotRequest } from '../../types/request.js';
import { enforceAIAccess } from '../access.js';
import { resolveModel } from '../resolve.js';
import type { SanitizedAIConfig, TranscribeAudio, TranscribeOpts } from '../types.js';
import { toProviderOptions } from './options.js';

export type TranscribeDeps = {
  gateway: Gateway;
  config: SanitizedAIConfig;
  logger: Logger;
};

export async function transcribeOperation(
  deps: TranscribeDeps,
  opts: TranscribeOpts,
): Promise<Awaited<ReturnType<typeof aiTranscribe>>> {
  const { gateway, config } = deps;
  const {
    model: input,
    req,
    overrideAccess,
    audio,
    language,
    providerOptions,
    ...aiSdkOpts
  } = opts;

  const shouldEnforceAccess = overrideAccess === false || (overrideAccess === undefined && !!req);

  const modelId = resolveModel(input, config);

  if (shouldEnforceAccess && req) {
    await enforceAIAccess({
      req: req as FrogBotRequest,
      method: 'transcribe',
      model: input,
      config,
    });
  }

  const audioData = await toAudioData(audio);

  const op = gateway.operation({
    operation: 'transcriptions',
    model: modelId,
    context: { req: req as FrogBotRequest | undefined },
  });

  await op.start();

  try {
    const result = await aiTranscribe({
      ...aiSdkOpts,
      audio: audioData,
      providerOptions: toProviderOptions(withLanguage({ modelId, language, providerOptions })),
      model: op.transcribeModel(),
    });

    await op.finish();

    return result;
  } catch (error) {
    await op.finish({ error });
    throw error;
  }
}

/** Adds `language` to the model's provider options in the shape its provider reads. */
export function withLanguage({
  modelId,
  language,
  providerOptions,
}: {
  modelId: string;
  language?: string;
  providerOptions?: Record<string, unknown>;
}): Record<string, unknown> | undefined {
  if (language == null) return providerOptions;

  const providerName = modelId.slice(0, modelId.indexOf('/'));

  return {
    ...providerOptions,
    [providerName]: {
      ...toTranscriptionLanguageOptions({ providerName, language }),
      ...(providerOptions?.[providerName] as Record<string, unknown> | undefined),
    },
  };
}

async function toAudioData(audio: TranscribeAudio) {
  if (audio instanceof Blob) return new Uint8Array(await audio.arrayBuffer());

  if (audio instanceof ReadableStream) {
    return new Uint8Array(await new Response(audio).arrayBuffer());
  }

  return audio;
}
