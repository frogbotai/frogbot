import type { GatewayOperation } from '@frogbotai/gateway';
import {
  experimental_streamTranscribe as aiStreamTranscribe,
  InvalidArgumentError,
  type TranscriptionModel,
  UnsupportedFunctionalityError,
} from 'ai';

import type { FrogBotRequest } from '../../types/request.js';
import { enforceAIAccess } from '../access.js';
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
  onStart: (error?: unknown) => void,
): TranscriptionModel {
  return new Proxy(model, {
    get(target, property, receiver) {
      const value: unknown = Reflect.get(target, property, receiver);

      if (property !== 'doStream' || typeof value !== 'function') return value;

      return async (options: unknown) => {
        try {
          const result = (await value.call(target, options)) as StreamResult;

          onStart();

          return { ...result, stream: finishOnEnd(result.stream, finish) };
        } catch (error) {
          await finish(error);
          onStart(error);
          throw error;
        }
      };
    },
  });
}

function clipOnlyError(error: unknown): UnsupportedFunctionalityError | undefined {
  if (UnsupportedFunctionalityError.isInstance(error)) return error;

  if (
    InvalidArgumentError.isInstance(error) &&
    'argument' in error &&
    error.argument === 'modelId'
  ) {
    return new UnsupportedFunctionalityError({
      functionality: 'streaming transcription',
      message: error.message,
    });
  }

  return undefined;
}

/**
 * Streams live audio to `model` and returns the AI SDK's `streamTranscribe` result. Access works as
 * `transcribe`'s, and a call that names no `language` uses `ai.transcriptionLanguage`. The usage row
 * is written when the stream ends. Rejects with the AI SDK's `UnsupportedFunctionalityError`, after
 * the access check, for a model that can only transcribe a clip.
 */
export async function streamTranscribeOperation(
  deps: TranscribeDeps,
  opts: StreamTranscribeOpts,
): Promise<ReturnType<typeof aiStreamTranscribe>> {
  const { gateway, config } = deps;
  const {
    model: input,
    req,
    overrideAccess,
    language = config.transcriptionLanguage,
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

  const op = gateway.operation({
    operation: 'transcriptions',
    model: modelId,
    context: { req: req as FrogBotRequest | undefined },
  });

  await op.start();

  const finish = (error?: unknown) => op.finish(error === undefined ? undefined : { error });

  try {
    return await new Promise((resolve, reject) => {
      const result = aiStreamTranscribe({
        ...aiSdkOpts,
        providerOptions: toProviderOptions(withLanguage({ modelId, language, providerOptions })),
        model: withFinish(op.transcribeModel(), finish, (error) => {
          const refusal = clipOnlyError(error);

          if (refusal) reject(refusal);
          else resolve(result);
        }),
      });
    });
  } catch (error) {
    await finish(error);
    throw error;
  }
}
