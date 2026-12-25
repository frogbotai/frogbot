import { type Config as PayloadConfig, defaultLoggerOptions } from 'payload';

import { defineEnv } from '../env/defineEnv.js';
import { frogbotEnv } from '../env/frogbotEnv.js';

/** JSON lines in production, Payload's pretty output elsewhere, both at `LOG_LEVEL`. */
export function defaultLogger(): NonNullable<PayloadConfig['logger']> {
  const { logLevel: level } = defineEnv({ logLevel: frogbotEnv.logLevel });

  return process.env.NODE_ENV === 'production'
    ? { options: { level } }
    : { destination: defaultLoggerOptions, options: { level } };
}
