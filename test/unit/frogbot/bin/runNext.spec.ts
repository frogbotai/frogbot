import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  spawn: vi.fn(),
  existsSync: vi.fn(),
  resolve: vi.fn((_spec: string) => '/proj/node_modules/next/dist/bin/next'),
}));

vi.mock('node:child_process', () => ({ spawn: mocks.spawn }));

vi.mock('node:fs', () => ({
  existsSync: mocks.existsSync,
  default: { existsSync: mocks.existsSync },
}));

vi.mock('node:module', () => ({
  createRequire: () => ({ resolve: mocks.resolve }),
  default: { createRequire: () => ({ resolve: mocks.resolve }) },
}));

import {
  canResolveFromProject,
  findNextConfig,
  runNext,
} from '../../../../packages/frogbot/src/bin/runNext.js';

type SpawnedChild = {
  kill: ReturnType<typeof vi.fn>;
  on: ReturnType<typeof vi.fn>;
};

function mockChild(): SpawnedChild {
  return { kill: vi.fn(), on: vi.fn() };
}

describe('findNextConfig', () => {
  it('returns the first matching next.config file', () => {
    mocks.existsSync.mockImplementation((p: string) => p.endsWith('next.config.ts'));

    expect(findNextConfig('/proj')).toBe('/proj/next.config.ts');
  });

  it('checks all supported extensions', () => {
    mocks.existsSync.mockImplementation((p: string) => p.endsWith('next.config.cjs'));

    expect(findNextConfig('/proj')).toBe('/proj/next.config.cjs');
  });

  it('returns null when no next.config exists', () => {
    mocks.existsSync.mockReturnValue(false);

    expect(findNextConfig('/proj')).toBeNull();
  });
});

describe('canResolveFromProject', () => {
  it('returns true when the specifier resolves', () => {
    expect(canResolveFromProject('/proj', 'typescript')).toBe(true);
  });

  it('returns false when the specifier cannot be resolved', () => {
    mocks.resolve.mockImplementationOnce(() => {
      throw new Error('not found');
    });

    expect(canResolveFromProject('/proj', 'typescript')).toBe(false);
  });
});

describe('runNext on Windows, which keeps `frogbot` running beside Next', () => {
  let exitSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit');
    });

    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(process, 'platform', 'get').mockReturnValue('win32');
    mocks.resolve.mockImplementation(() => '/proj/node_modules/next/dist/bin/next');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    mocks.spawn.mockReset();
    mocks.existsSync.mockReset();
    mocks.resolve.mockReset();
  });

  it('errors with a clear message and exits 1 when no next.config is present', () => {
    mocks.existsSync.mockReturnValue(false);

    expect(() => runNext('dev')).toThrow('process.exit');
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('no next.config'));
    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(mocks.spawn).not.toHaveBeenCalled();
  });

  it('errors and exits 1 when `next` cannot be resolved', () => {
    mocks.existsSync.mockReturnValue(true);

    mocks.resolve.mockImplementation((spec: string) => {
      if (spec === 'next/dist/bin/next') throw new Error('not found');

      return '/proj/node_modules/next/dist/bin/next';
    });

    expect(() => runNext('dev')).toThrow('process.exit');
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('could not resolve `next`'));
    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(mocks.spawn).not.toHaveBeenCalled();
  });

  it('spawns the resolved next bin with the command and passthrough args', () => {
    mocks.existsSync.mockReturnValue(true);
    mocks.spawn.mockReturnValue(mockChild());

    runNext('dev', ['-p', '4000']);

    expect(mocks.spawn).toHaveBeenCalledTimes(1);

    const [execPath, spawnArgs, options] = mocks.spawn.mock.calls[0] as [
      string,
      string[],
      Record<string, unknown>,
    ];

    expect(execPath).toBe(process.execPath);
    expect(spawnArgs[0]).toContain('next');
    expect(spawnArgs.slice(1)).toEqual(['dev', '-p', '4000', '-H', '127.0.0.1']);
    expect(options).toMatchObject({ cwd: process.cwd(), stdio: 'inherit' });
  });

  it('marks `next dev` for local sign-in and `next start` against it, over the shell and `.env`', () => {
    mocks.existsSync.mockReturnValue(true);
    mocks.spawn.mockReturnValue(mockChild());
    vi.stubEnv('FROGBOT_LOCAL_SIGN_IN', '1');

    runNext('dev');
    runNext('start');

    const envs = mocks.spawn.mock.calls.map(
      ([, , options]) => (options as { env: NodeJS.ProcessEnv }).env.FROGBOT_LOCAL_SIGN_IN,
    );

    expect(envs).toEqual(['1', '0']);

    vi.unstubAllEnvs();
  });

  it('keeps `next dev` on this computer, so another computer on the network cannot reach local sign-in', () => {
    mocks.existsSync.mockReturnValue(true);
    mocks.spawn.mockReturnValue(mockChild());

    runNext('dev');
    runNext('dev', ['--hostname', 'localhost']);
    runNext('dev', ['-H', '0.0.0.0']);
    runNext('dev', ['--hostname=192.168.1.5']);
    runNext('dev', ['-H', '127.0.0.1', '-H', '0.0.0.0']);
    runNext('dev', ['--hostname=127.0.0.1', '--hostname', '0.0.0.0']);
    runNext('dev', ['-H0.0.0.0']);

    const calls = mocks.spawn.mock.calls.map(([, args, options]) => ({
      args: (args as string[]).slice(2),
      signIn: (options as { env: NodeJS.ProcessEnv }).env.FROGBOT_LOCAL_SIGN_IN,
    }));

    expect(calls).toEqual([
      { args: ['-H', '127.0.0.1'], signIn: '1' },
      { args: ['--hostname', 'localhost'], signIn: '1' },
      { args: ['-H', '0.0.0.0'], signIn: '0' },
      { args: ['--hostname=192.168.1.5'], signIn: '0' },
      { args: ['-H', '127.0.0.1', '-H', '0.0.0.0'], signIn: '0' },
      { args: ['--hostname=127.0.0.1', '--hostname', '0.0.0.0'], signIn: '0' },
      { args: ['-H0.0.0.0'], signIn: '0' },
    ]);
  });

  it('exits with the child exit code', () => {
    mocks.existsSync.mockReturnValue(true);
    const child = mockChild();
    mocks.spawn.mockReturnValue(child);

    runNext('start');

    const exitHandler = child.on.mock.calls.find(([event]) => event === 'exit')?.[1] as (
      code: number | null,
    ) => void;

    expect(() => exitHandler(3)).toThrow('process.exit');
    expect(exitSpy).toHaveBeenCalledWith(3);
  });

  it('exits 0 when the child exit code is null', () => {
    mocks.existsSync.mockReturnValue(true);
    const child = mockChild();
    mocks.spawn.mockReturnValue(child);

    runNext('start');

    const exitHandler = child.on.mock.calls.find(([event]) => event === 'exit')?.[1] as (
      code: number | null,
    ) => void;

    expect(() => exitHandler(null)).toThrow('process.exit');
    expect(exitSpy).toHaveBeenCalledWith(0);
  });

  it('fails fast when next.config.ts exists but typescript is not installed', () => {
    mocks.existsSync.mockImplementation((p: string) => p.endsWith('next.config.ts'));

    mocks.resolve.mockImplementation((spec: string) => {
      if (spec === 'typescript') throw new Error('not found');

      return '/proj/node_modules/next/dist/bin/next';
    });

    expect(() => runNext('start')).toThrow('process.exit');
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('requires TypeScript at runtime'),
    );
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('next.config.mjs'));
    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(mocks.spawn).not.toHaveBeenCalled();
  });

  it('proceeds with next.config.ts when typescript is installed', () => {
    mocks.existsSync.mockReturnValue(true);
    mocks.spawn.mockReturnValue(mockChild());

    runNext('start');

    expect(mocks.spawn).toHaveBeenCalledTimes(1);
  });
});
