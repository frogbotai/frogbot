import type * as ChildProcess from 'node:child_process';

import { beforeEach, describe, expect, it, vi } from 'vitest';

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

function app(env: NodeJS.ProcessEnv): App {
  return { dir: '/app', env, log: { write: () => {}, stream: () => () => {} } };
}

describe('devRuntime', () => {
  beforeEach(() => mocks.spawn.mockClear());

  it('runs `next dev` with webpack on the given port', () => {
    devRuntime.start(app({ NODE_ENV: 'development' }), 'a', 4100);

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

  it("leaves the bundler to Next.js when the app's env sets TURBOPACK", () => {
    devRuntime.start(app({ NODE_ENV: 'development', TURBOPACK: '1' }), 'a', 4100);

    const [, args] = mocks.spawn.mock.calls[0];

    expect(args).not.toContain('--webpack');
  });
});
