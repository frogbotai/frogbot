import type { VMDriver } from 'frogbot/vm';
import { describe, expect, it } from 'vitest';

import {
  masked,
  masker,
  runStep,
} from '../../../packages/plugins/plugin-environments/src/scripts.js';

const TOKEN = 'ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

function driverPrinting(...reads: string[]): VMDriver {
  const encoder = new TextEncoder();
  let index = 0;
  let offset = 0;

  return {
    exec: {
      list: () => Promise.resolve([]),
      start: () => Promise.resolve(),
      read: () => {
        const data = encoder.encode(reads[index] ?? '');
        const chunk = { offset, stream: 'stderr' as const, data };

        index += 1;
        offset += data.length;

        return Promise.resolve({
          chunks: [chunk],
          next: offset,
          ...(index >= reads.length ? { exit: { code: 1 } } : {}),
        });
      },
    },
  } as unknown as VMDriver;
}

async function failureOf(...reads: string[]): Promise<string> {
  const failure = await runStep({
    command: 'setup',
    driver: driverPrinting(...reads),
    kind: 'setup',
    mask: masker({ GITHUB_TOKEN: TOKEN }),
  }).catch((error: Error) => error);

  return (failure as Error).message;
}

it('never shows part of a value when the output window cuts it', async () => {
  const message = await failureOf(`noise ${TOKEN}\n${`${TOKEN}\n`.repeat(194)}${'a'.repeat(7)}`);

  expect(message).not.toContain(TOKEN.slice(-20));
});

it('masks a value split across two reads of one long line', async () => {
  const message = await failureOf(
    `${'a'.repeat(16_010)}${TOKEN.slice(0, 20)}`,
    `${TOKEN.slice(20)} done`,
  );

  expect(message).not.toContain(TOKEN.slice(-20));
  expect(message).toContain('*** done');
});

describe('masked', () => {
  const TOKEN = 'ghp_a-long-secret-token';
  const failure = (error: Error) =>
    masked(masker({ GITHUB_TOKEN: TOKEN }), () => Promise.reject(error)).catch(
      (caught: unknown) => caught,
    );

  it('hides a credential far into a long body', async () => {
    const error = Object.assign(new Error('proxy 502'), { body: `${'x'.repeat(12_000)}${TOKEN}` });

    expect(await failure(error)).not.toHaveProperty('body');
  });

  it('keeps an abort recognizable', async () => {
    const error = new DOMException(`stopped with ${TOKEN}`, 'AbortError');

    expect(await failure(error)).toMatchObject({ name: 'AbortError', message: 'stopped with ***' });
  });
});
