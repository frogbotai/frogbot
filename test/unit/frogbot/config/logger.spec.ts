import { Writable } from 'node:stream';

import { defaultLoggerOptions } from 'payload';
import { pino } from 'pino';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildConfig } from '../../../../packages/frogbot/src/config/build.js';
import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';
import { getPayloadConfig } from '../../../../packages/frogbot/src/exports/internal.js';

async function buildPayloadConfig(extra: Partial<FrogBotConfig> = {}) {
  const config = await buildConfig({
    secret: 'test-secret',
    db: { defaultIDType: 'number', init: () => ({}) } as unknown as FrogBotConfig['db'],
    typescript: { autoGenerate: false },
    collections: [],
    ...extra,
  });

  return getPayloadConfig(config);
}

function loggerOptions(logger: Awaited<ReturnType<typeof buildPayloadConfig>>['logger']) {
  if (!logger || logger === 'sync' || !('options' in logger)) {
    throw new Error('expected logger options');
  }

  return logger;
}

describe('the default logger', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('writes JSON lines at LOG_LEVEL in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('LOG_LEVEL', 'trace');

    const { destination, options } = loggerOptions((await buildPayloadConfig()).logger);
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk: Buffer, _encoding, done) {
        lines.push(chunk.toString());
        done();
      },
    });

    pino({ level: options.level }, sink).trace({ a: 1 }, 'hello');

    expect(destination).toBeUndefined();
    expect(options.transport).toBeUndefined();
    expect(JSON.parse(lines.join(''))).toMatchObject({ a: 1, level: 10, msg: 'hello' });
  });

  it('keeps the pretty output outside production, at LOG_LEVEL', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('LOG_LEVEL', 'debug');

    const { destination, options } = loggerOptions((await buildPayloadConfig()).logger);

    expect(destination).toBe(defaultLoggerOptions);
    expect(options.level).toBe('debug');
  });

  it('defaults to info', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('LOG_LEVEL', '');

    expect(loggerOptions((await buildPayloadConfig()).logger).options.level).toBe('info');
  });

  it('rejects an unknown LOG_LEVEL', async () => {
    vi.stubEnv('LOG_LEVEL', 'verbose');

    await expect(buildPayloadConfig()).rejects.toThrow('LOG_LEVEL');
  });

  it('leaves a configured logger alone', async () => {
    vi.stubEnv('LOG_LEVEL', 'trace');
    const logger = { options: { level: 'warn' } };

    expect((await buildPayloadConfig({ logger })).logger).toBe(logger);
  });
});
