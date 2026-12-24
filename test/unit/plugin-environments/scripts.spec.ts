import type { VMDriver } from 'frogbot/vm';
import { expect, it } from 'vitest';

import { masker, runStep } from '../../../packages/plugins/plugin-environments/src/scripts.js';

const TOKEN = 'ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

function driverPrinting(text: string): VMDriver {
  const data = new TextEncoder().encode(text);

  return {
    exec: {
      list: () => Promise.resolve([]),
      start: () => Promise.resolve(),
      read: () =>
        Promise.resolve({
          chunks: [{ offset: 0, stream: 'stderr', data }],
          next: data.length,
          exit: { code: 1 },
        }),
    },
  } as unknown as VMDriver;
}

it('never shows part of a value when the output window cuts it', async () => {
  const output = `noise ${TOKEN}\n${`${TOKEN}\n`.repeat(194)}${'a'.repeat(7)}`;
  const failure = await runStep({
    command: 'setup',
    driver: driverPrinting(output),
    kind: 'setup',
    mask: masker({ GITHUB_TOKEN: TOKEN }),
  }).catch((error: Error) => error);

  expect((failure as Error).message).not.toContain(TOKEN.slice(-20));
});
