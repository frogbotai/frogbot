import type { Gateway } from '@frogbotai/gateway';
import {
  createDownload,
  experimental_generateVideo as aiGenerateVideo,
  experimental_getVideoStatus as aiGetVideoStatus,
  experimental_startVideo as aiStartVideo,
} from 'ai';

import type { Logger } from '../../frogbot.js';
import type { FrogBotRequest } from '../../types/request.js';
import { enforceAIAccess } from '../access.js';
import { resolveModel } from '../resolve.js';
import type {
  BaseAIOpts,
  GeneratedVideo,
  GenerateVideoOpts,
  GetVideoStatusOpts,
  GetVideoStatusResult,
  SanitizedAIConfig,
  StartVideoOpts,
  StartVideoResult,
} from '../types.js';
import { toProviderOptions } from './options.js';

export type GenerateVideoDeps = {
  gateway: Gateway;
  config: SanitizedAIConfig;
  logger: Logger;
};

export async function generateVideoOperation(
  deps: GenerateVideoDeps,
  opts: GenerateVideoOpts,
): Promise<Awaited<ReturnType<typeof aiGenerateVideo>>> {
  const { gateway, config } = deps;
  const { model: input, req, overrideAccess, providerOptions, ...aiSdkOpts } = opts;
  const shouldEnforceAccess = overrideAccess === false || (overrideAccess === undefined && !!req);

  const modelId = resolveModel(input, config);

  if (shouldEnforceAccess && req) {
    await enforceAIAccess({
      req: req as FrogBotRequest,
      method: 'generateVideo',
      model: input,
      config,
    });
  }

  const op = gateway.operation({
    operation: 'videos',
    model: modelId,
    context: { req: req as FrogBotRequest | undefined },
  });

  await op.start();

  try {
    const result = await aiGenerateVideo({
      ...aiSdkOpts,
      model: op.videoModel(),
      providerOptions: toProviderOptions(providerOptions),
    });

    await op.finish();

    return result;
  } catch (error) {
    await op.finish({ error });
    throw error;
  }
}

type VideoData = Extract<
  Awaited<ReturnType<typeof aiGetVideoStatus>>,
  { status: 'completed' }
>['videos'][number];

async function videoOperation(
  { gateway, config }: GenerateVideoDeps,
  { model: input, req, overrideAccess }: Pick<BaseAIOpts, 'model' | 'req' | 'overrideAccess'>,
) {
  const modelId = resolveModel(input, config);

  if ((overrideAccess === false || (overrideAccess === undefined && !!req)) && req) {
    await enforceAIAccess({
      req: req as FrogBotRequest,
      method: 'generateVideo',
      model: input,
      config,
    });
  }

  return gateway.operation({
    operation: 'videos',
    model: modelId,
    context: { req: req as FrogBotRequest | undefined },
  });
}

/**
 * Starts a video generation and returns at once with the provider's `operation` reference. This
 * is the paid call: it runs the AI access check and the gateway's operation hooks, as
 * `generateVideo` does.
 */
export async function startVideoOperation(
  deps: GenerateVideoDeps,
  opts: StartVideoOpts,
): Promise<StartVideoResult> {
  const { model, req, overrideAccess, providerOptions, ...aiSdkOpts } = opts;
  const op = await videoOperation(deps, { model, req, overrideAccess });

  await op.start();

  try {
    const result = await aiStartVideo({
      ...aiSdkOpts,
      model: op.videoModel(),
      providerOptions: toProviderOptions(providerOptions),
    });

    await op.finish();

    return { operation: result.operation, warnings: result.warnings };
  } catch (error) {
    await op.finish({ error });
    throw error;
  }
}

const download = createDownload();

async function videoBytes(
  video: VideoData,
  abortSignal: AbortSignal | undefined,
): Promise<GeneratedVideo> {
  if (video.type === 'binary') return { uint8Array: video.data, mediaType: video.mediaType };

  if (video.type === 'base64') {
    return { uint8Array: Buffer.from(video.data, 'base64'), mediaType: video.mediaType };
  }

  if (video.type !== 'url') {
    throw new Error(`The video model returned a ${video.type} video, which FrogBot can't read.`);
  }

  const file = await download({ url: new URL(video.url), ...(abortSignal ? { abortSignal } : {}) });

  return { uint8Array: file.data, mediaType: video.mediaType || file.mediaType || 'video/mp4' };
}

/**
 * Checks a video `startVideo` started, once. A finished video comes back as bytes. A status check
 * costs nothing, so it runs the AI access check but not the operation hooks.
 */
export async function getVideoStatusOperation(
  deps: GenerateVideoDeps,
  opts: GetVideoStatusOpts,
): Promise<GetVideoStatusResult> {
  const { model, req, overrideAccess, operation, abortSignal, headers } = opts;
  const op = await videoOperation(deps, { model, req, overrideAccess });

  const result = await aiGetVideoStatus(op.videoModel(), {
    operation,
    ...(abortSignal ? { abortSignal } : {}),
    ...(headers ? { headers } : {}),
  });

  if (result.status === 'pending') return { status: 'pending' };
  if (result.status === 'error') return { status: 'error', error: result.error };

  return {
    status: 'completed',
    videos: await Promise.all(result.videos.map((video) => videoBytes(video, abortSignal))),
    warnings: result.warnings,
  };
}
