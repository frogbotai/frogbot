import type * as ChildProcess from 'node:child_process';

import { describe, expect, it, vi } from 'vitest';

import type * as RunNext from '../../../../../packages/frogbot/src/bin/runNext.js';

const mocks = vi.hoisted(() => ({
  spawn: vi.fn((_command: string, _args: string[]) => ({
    stdout: { on: vi.fn() },
    stderr: { on: vi.fn() },
  })),
}));

vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof ChildProcess>()),
  spawn: mocks.spawn,
}));

vi.mock('../../../../../packages/frogbot/src/bin/runNext.js', async (importOriginal) => ({
  ...(await importOriginal<typeof RunNext>()),
  resolveNextBin: () => '/app/node_modules/next/dist/bin/next',
}));

import { devRuntime } from '../../../../../packages/frogbot/src/bin/service/devRuntime.js';
import type { App } from '../../../../../packages/frogbot/src/bin/service/runtime.js';

describe('devRuntime', () => {
  it('runs `next dev` with webpack on the given port', () => {
    const app: App = {
      dir: '/app',
      env: process.env,
      log: { write: () => {}, stream: () => () => {} },
    };

    devRuntime.start(app, 'a', 4100);

    const [, args] = mocks.spawn.mock.calls[0];

    expect(args).toEqual([
      '/app/node_modules/next/dist/bin/next',
      'dev',
      '--webpack',
      '-p',
      '4100',
      '-H',
      '127.0.0.1',
    ]);
  });
});
