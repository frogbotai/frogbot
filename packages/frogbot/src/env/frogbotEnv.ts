import { env } from './builders.js';
import { parseEnum } from './parse.js';

const logLevels = ['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'] as const;

export const frogbotEnv = Object.freeze({
  databaseUrl: env.string().required(),
  frogbotSecret: env.string().required(),
  // Any case, so `LOG_LEVEL=DEBUG` works as in most ops setups.
  logLevel: env
    .custom((raw) => {
      const result = parseEnum(logLevels, raw.toLowerCase());

      if (!result.success) throw new Error(result.error);

      return result.value;
    })
    .default('info'),
  nodeEnv: env.enum(['development', 'production', 'test']).default('production'),
  port: env.number().default(3000),
});
