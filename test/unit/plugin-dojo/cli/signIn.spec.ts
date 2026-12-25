import { mkdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import {
  authPath,
  deviceLogin,
  readToken,
} from '../../../../packages/plugins/plugin-dojo/src/cli/auth.js';
import { runDojo } from '../../../../packages/plugins/plugin-dojo/src/cli/commands.js';
import { ShareError } from '../../../../packages/plugins/plugin-dojo/src/cli/error.js';
import { startFakeDojo } from './fakeDojo.js';
import { tempDir, testIO } from './helpers.js';

async function setup() {
  const dojo = await startFakeDojo();
  const env = { XDG_CONFIG_HOME: await tempDir() };

  const login = async (
    options: Omit<Parameters<typeof testIO>[0], 'cwd' | 'env'> = {},
    waits = true,
  ) => {
    const io = testIO({ cwd: env.XDG_CONFIG_HOME, env, ...options });
    const token = await deviceLogin({ ...io.io, waits }, dojo.url).catch((error: Error) => error);

    return { token, ...io };
  };

  const codeRequests = () => dojo.paths().filter((path) => path === 'POST /api/cli/device/code');

  return { dojo, env, login, codeRequests };
}

describe('Dojo device sign-in', () => {
  it('prints the link that carries the code, then the code itself', async () => {
    const { dojo, env, login } = await setup();
    const result = await login();

    expect(result.token).toBe('fb_test_1');
    expect(result.stdout()).toEqual([
      '[frogbot] Sign in to Dojo: open this link and confirm the code.',
      `${dojo.url}/device?user_code=BCDF-GHJK`,
      'Code: BCDF-GHJK',
      '[frogbot] Signed in.',
    ]);
    expect(await readToken(env, dojo.url)).toBe('fb_test_1');
  });

  it('asks for the code to be entered when Dojo sends no link with it', async () => {
    const { dojo, login } = await setup();

    dojo.noCompleteUri = true;

    const result = await login();

    expect(result.stdout().slice(0, 3)).toEqual([
      '[frogbot] Sign in to Dojo: open this link and enter the code.',
      `${dojo.url}/device`,
      'Code: BCDF-GHJK',
    ]);
  });

  it('starts a new code by itself when one expires with --wait', async () => {
    const { dojo, login, codeRequests } = await setup();

    dojo.expiredCodes = 1;

    const result = await login();

    expect(result.token).toBe('fb_test_1');
    expect(codeRequests()).toHaveLength(2);
    expect(result.stdout()).toContain("[frogbot] The sign-in code expired. Here's a new one.");
    expect(result.stdout().filter((line) => line === 'Code: BCDF-GHJK')).toHaveLength(2);
  });

  it('gives up after three expired codes with --wait', async () => {
    const { dojo, login, codeRequests } = await setup();

    dojo.expiredCodes = 3;

    const result = await login();

    expect(result.token).toBeInstanceOf(Error);
    expect((result.token as Error).message).toBe(
      'The sign-in code expired. Run the command again.',
    );
    expect(codeRequests()).toHaveLength(3);
  });

  it('offers a new code with a TTY and opens its link', async () => {
    const { dojo, login, codeRequests } = await setup();

    dojo.expiredCodes = 2;

    const result = await login({ isTTY: true, confirm: true });
    const link = `${dojo.url}/device?user_code=BCDF-GHJK`;

    expect(result.token).toBe('fb_test_1');
    expect(result.asked).toEqual(['Get a new code?', 'Get a new code?']);
    expect(result.opened).toEqual([link, link, link]);
    expect(codeRequests()).toHaveLength(3);
  });

  it('stops when the person declines a new code', async () => {
    const { dojo, login, codeRequests } = await setup();

    dojo.expiredCodes = 1;

    const result = await login({ isTTY: true, confirm: false });

    expect((result.token as Error).message).toBe(
      'The sign-in code expired. Run the command again.',
    );
    expect(result.stdout()).toContain('[frogbot] The sign-in code expired.');
    expect(codeRequests()).toHaveLength(1);
  });
});

describe('Dojo device sign-in without a terminal', () => {
  const step = (token: unknown) => (token instanceof ShareError ? token.step : undefined);

  it('hands two runs started at once the same code, so one confirmation signs in', async () => {
    const { dojo, env, login } = await setup();

    dojo.distinctCodes = true;

    const [a, b] = await Promise.all([login({}, false), login({}, false)]);
    const kept = JSON.parse(await readFile(authPath(env), 'utf8')) as {
      pending: Record<string, { userCode: string }>;
    };

    expect(step(a.token)?.userCode).toBe(step(b.token)?.userCode);
    expect(kept.pending[dojo.url]?.userCode).toBe(step(a.token)?.userCode);
  });

  it('keeps the code when Dojo cannot be reached on the rerun', async () => {
    const { dojo, login } = await setup();

    await login({}, false);

    const fetchBefore = globalThis.fetch;

    globalThis.fetch = () => Promise.reject(new TypeError('fetch failed'));

    const failed = await login({}, false).finally(() => {
      globalThis.fetch = fetchBefore;
    });

    expect(failed.token).toBeInstanceOf(ShareError);
    expect(failed.token).toMatchObject({ code: 'DOJO_UNREACHABLE' });

    dojo.pendingPolls = 0;

    expect((await login({}, false)).token).toBe('fb_test_1');
    expect(dojo.paths().filter((path) => path === 'POST /api/cli/device/code')).toHaveLength(1);
  });

  it('keeps the code when Dojo answers 503 on the rerun', async () => {
    const { dojo, login } = await setup();

    await login({}, false);

    const fetchBefore = globalThis.fetch;

    globalThis.fetch = () => Promise.resolve(new Response('Bad Gateway', { status: 503 }));

    const failed = await login({}, false).finally(() => {
      globalThis.fetch = fetchBefore;
    });

    expect((failed.token as Error).message).toBe(
      "Couldn't reach Dojo to finish the sign-in (503). Run the command again.",
    );

    dojo.pendingPolls = 0;

    expect((await login({}, false)).token).toBe('fb_test_1');
    expect(dojo.paths().filter((path) => path === 'POST /api/cli/device/code')).toHaveLength(1);
  });

  it('keeps the code when Dojo answers 5xx with an OAuth error body', async () => {
    const { dojo, login } = await setup();

    await login({}, false);

    const fetchBefore = globalThis.fetch;

    globalThis.fetch = () =>
      Promise.resolve(Response.json({ error: 'server_error' }, { status: 500 }));

    const failed = await login({}, false).finally(() => {
      globalThis.fetch = fetchBefore;
    });

    expect((failed.token as Error).message).toBe(
      "Couldn't reach Dojo to finish the sign-in (500). Run the command again.",
    );

    dojo.pendingPolls = 0;

    expect((await login({}, false)).token).toBe('fb_test_1');
    expect(dojo.paths().filter((path) => path === 'POST /api/cli/device/code')).toHaveLength(1);
  });

  it('waits for a held lock instead of writing past it', async () => {
    const { env, login } = await setup();
    const lock = `${authPath(env)}.lock`;

    await mkdir(dirname(lock), { recursive: true });
    await writeFile(lock, '');

    const started = Date.now();
    let finished = false;
    const signingIn = login({}, false).then((result) => {
      finished = true;

      return result;
    });

    await vi.waitFor(
      () => {
        if (Date.now() - started < 2500) throw new Error('The lock is still young.');
      },
      { timeout: 5000, interval: 50 },
    );

    expect(finished).toBe(false);
    await expect(readFile(authPath(env), 'utf8')).rejects.toThrow();

    await rm(lock);

    expect(step((await signingIn).token)?.needs).toBe('sign-in');
  }, 10_000);

  it('breaks a lock older than 10 s', async () => {
    const { env, login } = await setup();
    const lock = `${authPath(env)}.lock`;
    const old = new Date(Date.now() - 11_000);

    await mkdir(dirname(lock), { recursive: true });
    await writeFile(lock, '');
    await utimes(lock, old, old);

    expect(step((await login({}, false)).token)?.needs).toBe('sign-in');
  });

  it('drops the kept code when Dojo denies it', async () => {
    const { dojo, env, login } = await setup();

    await login({}, false);
    dojo.denied = true;

    expect(((await login({}, false)).token as Error).message).toBe('Sign-in was denied.');
    await expect(readFile(authPath(env), 'utf8')).rejects.toThrow();
  });

  it('forgets a kept code on logout', async () => {
    const { dojo, env, login } = await setup();

    await login({}, false);

    const io = testIO({ cwd: env.XDG_CONFIG_HOME, env: { ...env, FROGBOT_DOJO_URL: dojo.url } });

    expect(await runDojo(['logout'], io.io)).toBe(0);
    await expect(readFile(authPath(env), 'utf8')).rejects.toThrow();
  });
});
