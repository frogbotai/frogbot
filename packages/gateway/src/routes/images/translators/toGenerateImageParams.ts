import type { JSONValue } from 'ai';

import { createProviderOptions } from '../../../shared/providerOptions.js';
import type { ImagesRequest } from '../schema.js';

export type GenerateImageParams = {
  prompt: string;
  n?: number;
  size?: `${number}x${number}`;
  providerOptions: Record<string, Record<string, JSONValue>>;
};

export type ToGenerateImageParamsArgs = {
  body: ImagesRequest;
  providerName: string;
};

export function toGenerateImageParams(args: ToGenerateImageParamsArgs): GenerateImageParams {
  const { body, providerName } = args;

  return {
    prompt: body.prompt,
    ...(body.n != null && { n: body.n }),
    ...(body.size != null && body.size !== 'auto' && { size: body.size as `${number}x${number}` }),
    providerOptions: createProviderOptions({
      providerName,
      options: {
        quality: body.quality,
        style: body.style,
        user: body.user,
        background: body.background,
        moderation: body.moderation,
        outputFormat: body.output_format,
        outputCompression: body.output_compression,
        size: body.size === 'auto' ? 'auto' : undefined,
      },
    }),
  };
}
