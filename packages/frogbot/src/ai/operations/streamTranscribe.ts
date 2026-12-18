import type { GatewayOperation } from '@frogbotai/gateway';
import { ModelCannotStreamError } from '@frogbotai/gateway/errors';
import { experimental_streamTranscribe as aiStreamTranscribe, type TranscriptionModel } from 'ai';

import type { FrogBotRequest } from '../../types/request.js';
import { enforceAIAccess } from '../access.js';
import { canStreamTranscription } from '../catalog.js';
import { resolveModel } from '../resolve.js';
import type { StreamTranscribeOpts } from '../types.js';
import { toProviderOptions } from './options.js';
import { type TranscribeDeps, withLanguage } from './transcribe.js';

type GatewayTranscriptionModel = ReturnType<GatewayOperation['transcribeModel']>;

type StreamResult = {
  stream: ReadableStream<unknown>;
};

function finishOnEnd(
  stream: StreamResult['stream'],
  finish: (error?: unknown) => Promise<void>,
): StreamResult['stream'] {
  const reader = stream.getReader();

  return new ReadableStream({
    async pull(controller) {
      try {
        const next = await reader.read();
        if (next.done) {
          await finish();
          controller.close();

          return;
        }

        controller.enqueue(next.value);
      } catch (error) {
        await finish(error);
        controller.error(error);
      }
    },
    async cancel(reason) {
      await reader.cancel(reason);
      await finish(reason ?? new Error('Transcription stream was cancelled.'));
    },
  });
}

function withFinish(
  model: GatewayTranscriptionModel,
  finish: (error?: unknown) => Promise<void>,
): TranscriptionModel {
  return new Proxy(model, {
    get(target, property, receiver) {
      const value: unknown = Reflect.get(target, property, receiver);

      if (property !== 'doStream' || typeof value !== 'function') return value;

      return async (options: unknown) => {
        try {
          const result = (await value.call(target, options)) as StreamResult;

          return { ...result, stream: finishOnEnd(result.stream, finish) };
        } catch (error) {
          await finish(error);
          throw error;
        }
      };
    },
  });
}

/**
 * Streams live audio to `model` and returns the AI SDK's `streamTranscribe` result. Access and the
 * language work as `transcribe`'s; the usage row is written when the stream ends. Rejects with
 * `ModelCannotStreamError`, after the access check, for a model whose catalog entry doesn't stream.
 */
export async function streamTranscribeOperation(
  deps: TranscribeDeps,
  opts: StreamTranscribeOpts,
): Promise<ReturnType<typeof aiStreamTranscribe>> {
  const { gateway, config } = deps;
  const { model: input, req, overrideAccess, language, providerOptions, ...aiSdkOpts } = opts;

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

  if (!canStreamTranscription(modelId)) throw new ModelCannotStreamError(modelId);

  const op = gateway.operation({
    operation: 'transcriptions',
    model: modelId,
    context: { req: req as FrogBotRequest | undefined },
  });

  await op.start();

  const finish = (error?: unknown) => op.finish(error === undefined ? undefined : { error });

  try {
    return aiStreamTranscribe({
      ...aiSdkOpts,
      providerOptions: toProviderOptions(withLanguage({ modelId, language, providerOptions })),
      model: withFinish(op.transcribeModel(), finish),
    });
  } catch (error) {
    await finish(error);
    throw error;
  }
}
