import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { postgresAdapter } from '@frogbotai/db-postgres';
import { sqliteAdapter } from '@frogbotai/db-sqlite';
import {
  buildConfig,
  type CollectionBeforeOperationHook,
  completeSignIn,
  enableSignIn,
  type Endpoint,
} from 'frogbot';
import { FrogBot } from 'frogbot/test';
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { getTestDatabaseAdapter } from '../__helpers/shared/db/getTestDatabaseAdapter.js';

const baseURL = 'http://app.test';
const password = 'test-password';

type Body = Record<string, unknown>;

const database = process.env.FROGBOT_DATABASE || 'sqlite';

describe(`each user's session lock [${database}]`, () => {
  let frogbot: Awaited<ReturnType<FrogBot['init']>>;
  let databaseDir: string;
  let sequence = 0;
  let ann: string;
  let bob: string;
  let ids: Record<string, string | number>;
  let afterLogin: ((email: string) => Promise<void> | void) | undefined;
  let beforeOperation:
    | ((
        args: { data?: Body },
        operation: string,
      ) => { data?: Body; refreshToken?: string } | undefined)
    | undefined;

  const post = (
    path: string,
    { body, token, slug = 'people' }: { body?: Body; token?: string; slug?: string } = {},
  ) =>
    frogbot.handleRequest(
      new Request(`${baseURL}/api/${slug}/${path}`, {
        method: 'POST',
        redirect: 'manual',
        headers: {
          ...(token && { authorization: `JWT ${token}` }),
          ...(body && { 'content-type': 'application/json' }),
        },
        ...(body && { body: JSON.stringify(body) }),
      }),
    );

  const login = async (email: string, options: { password?: string; slug?: string } = {}) => {
    const response = await post('login', {
      body: { email, password: options.password ?? password },
      slug: options.slug,
    });

    const { token, refreshToken } = (await response.json()) as Record<string, string | undefined>;

    return { status: response.status, token: token!, refreshToken };
  };

  const me = async (token: string, slug = 'people') => {
    const response = await frogbot.handleRequest(
      new Request(`${baseURL}/api/${slug}/me`, { headers: { authorization: `JWT ${token}` } }),
    );

    return ((await response.json()) as { user: { email: string } | null }).user?.email;
  };

  const count = async (email: string, slug = 'people') =>
    (
      await frogbot.count({
        collection: slug,
        where: { email: { equals: email } },
        overrideAccess: true,
      })
    ).totalDocs;

  const createUser = async (email: string, slug = 'people') =>
    (
      await frogbot.create({
        collection: slug,
        data: { email, username: email.split('@')[0], password },
        overrideAccess: true,
      })
    ).id;

  const pause = () => {
    let enter!: () => void;
    let release!: () => void;
    const entered = new Promise<void>((resolve) => (enter = resolve));
    const released = new Promise<void>((resolve) => (release = resolve));
    onTestFinished(release);

    return { enter, entered, release, released };
  };

  const holdLogin = async (email: string) => {
    const held = pause();

    afterLogin = async (who) => {
      if (who !== email) return;
      held.enter();
      await held.released;
    };

    const pending = login(email);
    await held.entered;

    return { pending, release: held.release };
  };

  const waitsForSessionLock = async (pending: Promise<unknown>) => {
    const settled = vi.fn();
    void pending.then(settled, settled);
    const get = vi.spyOn(frogbot.kv, 'get');
    onTestFinished(() => get.mockRestore());

    await vi.waitFor(
      () => {
        const waits = get.mock.settledResults.filter(
          ({ type, value }, index) =>
            type === 'fulfilled' &&
            value &&
            String(get.mock.calls[index][0]).startsWith('auth:session:'),
        );

        expect(waits.length).toBeGreaterThanOrEqual(2);
      },
      { timeout: 5_000 },
    );

    expect(settled).not.toHaveBeenCalled();
  };

  const resetToken = async (email: string) => {
    const token = `reset-${email}`;

    await frogbot.db.updateOne({
      collection: 'people',
      id: ids[email],
      data: {
        resetPasswordToken: token,
        resetPasswordExpiration: new Date(Date.now() + 60_000).toISOString(),
      },
    });

    return token;
  };

  beforeAll(async () => {
    databaseDir = await mkdtemp(join(tmpdir(), 'frogbot-user-locks-'));

    const vouched = (slug: string): Endpoint => ({
      path: '/vouched',
      method: 'post',
      handler: async (req) => {
        const { email, refuse } = (await req.json!()) as { email: string; refuse?: boolean };

        return completeSignIn({
          req,
          collectionSlug: slug,
          method: 'vouched',
          email,
          returnTo: '/',
          verifyUser: () => {
            if (refuse) throw new Error('refused by the method');
          },
        });
      },
    });

    const rewrite: CollectionBeforeOperationHook = ({ args, operation }) =>
      (beforeOperation?.(args as { data?: Body }, operation) as typeof args | undefined) ?? args;

    const people = (slug: string, open: boolean) =>
      enableSignIn({
        slug,
        auth: {
          loginWithUsername: { allowEmailLogin: true, requireEmail: true, requireUsername: false },
          refreshTokens: true,
        },
        access: { read: () => true, ...(open && { create: () => true }) },
        endpoints: [vouched(slug)],
        hooks: {
          beforeOperation: [rewrite],
          afterLogin: [({ user }) => afterLogin?.(user.email as string)],
        },
        fields: [],
      });

    const config = await buildConfig({
      secret: 'user-lock-test-secret',
      serverURL: baseURL,
      db:
        database === 'postgres'
          ? postgresAdapter({ pool: { connectionString: process.env.POSTGRES_URL, max: 20 } })
          : await getTestDatabaseAdapter({
              sqlite: sqliteAdapter({ client: { url: `file:${join(databaseDir, 'locks.db')}` } }),
            }),
      admin: { user: 'people', importMap: { autoGenerate: false } },
      typescript: { autoGenerate: false },
      collections: [people('people', true), people('staff', false)],
    });

    frogbot = await new FrogBot().init({ config, disableOnInit: true });
  });

  beforeEach(async () => {
    afterLogin = undefined;
    beforeOperation = undefined;
    ann = `ann-${++sequence}@example.com`;
    bob = `bob-${sequence}@example.com`;
    ids = { [ann]: await createUser(ann), [bob]: await createUser(bob) };
  });

  afterAll(async () => {
    await frogbot?.destroy();
    await rm(databaseDir, { recursive: true, force: true });
  });

  describe.runIf(database === 'postgres')('while another sign-in is held in a hook', () => {
    it('signs one person in, refreshes and signs out', async () => {
      const finished = vi.fn();
      const held = await holdLogin(ann);
      void held.pending.then(finished);

      const { token } = await login(bob);

      expect((await post('refresh-token', { token })).status).toBe(200);
      expect((await post('logout', { token })).status).toBe(200);
      expect(await me(token)).toBeUndefined();
      expect((await post('vouched', { body: { email: bob } })).status).toBe(200);
      expect((await login('nobody@example.com')).status).toBe(401);
      expect(finished).not.toHaveBeenCalled();

      held.release();

      expect(await me((await held.pending).token)).toBe(ann);
    });
  });

  it('keeps every session when one person signs in many times at once, by email in any case or username', async () => {
    const names = [ann, ann.toUpperCase(), ` ${ann} `, ann.split('@')[0]];
    const logins = await Promise.all(
      Array.from({ length: 12 }, (_, index) => login(names[index % names.length])),
    );

    expect(logins.map(({ status }) => status)).toEqual(Array(12).fill(200));
    expect(await Promise.all(logins.map(({ token }) => me(token)))).toEqual(Array(12).fill(ann));
  });

  it('locks the person a beforeOperation hook signs in', async () => {
    const held = await holdLogin(ann);

    beforeOperation = (args, operation) =>
      operation === 'login' && args.data?.email === 'alias@example.com'
        ? { ...args, data: { ...args.data, email: ann } }
        : undefined;

    const aliased = login('alias@example.com');
    await waitsForSessionLock(aliased);
    held.release();
    const tokens = [(await held.pending).token, (await aliased).token];

    expect(await Promise.all(tokens.map((token) => me(token)))).toEqual([ann, ann]);
  });

  it.each(['reset', 'refresh'])(
    'ends the old session when a reset races a refresh and a beforeOperation hook gives the %s its token',
    async (rewritten) => {
      const { token, refreshToken } = await login(ann);
      const reset = await resetToken(ann);

      beforeOperation = (args, operation) => {
        if (operation === 'resetPassword' && args.data) {
          args.data.token = String(args.data.token).trim();
        }

        return operation === 'refresh' && rewritten === 'refresh'
          ? { ...args, refreshToken }
          : undefined;
      };

      const held = pause();

      afterLogin = async () => {
        held.enter();
        await held.released;
      };

      const resetting = post('reset-password', {
        body: { token: rewritten === 'reset' ? ` ${reset} ` : reset, password: 'new-password' },
      });

      await held.entered;

      const refreshing = post('refresh-token', rewritten === 'reset' ? { token } : {});

      await waitsForSessionLock(refreshing);
      held.release();

      expect((await resetting).status).toBe(200);

      const { refreshedToken } = (await (await refreshing).json()) as { refreshedToken?: string };

      expect(await me(token)).toBeUndefined();
      expect(refreshedToken ? await me(refreshedToken) : undefined).toBeUndefined();
    },
  );

  it.each(['refresh', 'refresh token', 'logout', 'reset', 'sign-in'])(
    'makes a %s wait for the same person',
    async (operation) => {
      const { token, refreshToken } = await login(ann);
      const reset = await resetToken(ann);

      expect(refreshToken).toBeTruthy();

      const held = await holdLogin(ann);
      const waiting = {
        refresh: () => post('refresh-token', { token }),
        'refresh token': () => post('refresh-token', { body: { refreshToken } }),
        logout: () => post('logout', { token }),
        reset: () => post('reset-password', { body: { token: reset, password: 'new-password' } }),
        'sign-in': () => post('vouched', { body: { email: ann } }),
      }[operation]!();

      await waitsForSessionLock(waiting);
      held.release();
      const during = await held.pending;

      expect((await waiting).status).toBe(200);
      expect(await me(token)).toBe(['logout', 'reset'].includes(operation) ? undefined : ann);
      expect(await me(during.token)).toBe(operation === 'reset' ? undefined : ann);
    },
  );

  it('ends every old session when a password reset races sign-ins, refreshes and a sign-out', async () => {
    const { token } = await login(ann);
    const { token: other } = await login(ann);
    const reset = await resetToken(ann);

    const [first, second, resetting] = await Promise.all([
      login(ann),
      login(ann),
      post('reset-password', { body: { token: reset, password: 'new-password' } }),
      post('refresh-token', { token: other }),
      post('logout', { token }),
    ]);

    expect(resetting.status).toBe(200);
    expect([await me(token), await me(other)]).toEqual([undefined, undefined]);

    expect([await me(first.token), await me(second.token)]).toEqual([undefined, undefined]);

    expect((await login(ann)).status).toBe(401);
    expect((await login(ann, { password: 'new-password' })).status).toBe(200);
  });

  it.runIf(database === 'postgres')(
    'signs in more people at once than the pool has connections when a hook queries outside the transaction',
    async () => {
      const crowd = Array.from({ length: 25 }, (_, index) => `crowd-${index}@example.com`);

      for (const email of crowd) await createUser(email);

      afterLogin = async () => {
        await frogbot.db.count({ collection: 'people' });
      };

      const logins = await Promise.all(crowd.map((email) => login(email)));

      expect(logins.map(({ status }) => status)).toEqual(Array(25).fill(200));
    },
  );

  it.runIf(database === 'postgres')(
    'signs in, under their own lock, the person an email moved to while the login waited',
    async () => {
      const rename = (from: string, to: string) =>
        frogbot.db.updateOne({ collection: 'people', id: ids[from], data: { email: to } });

      const hold = async (email: string) =>
        (await frogbot.kv.acquireLock(
          `auth:session:${JSON.stringify(['people', String(ids[email])])}`,
          30_000,
        ))!;

      const locks = [await hold(ann), await hold(bob)];
      const waiting = login(ann);
      await waitsForSessionLock(waiting);
      await rename(ann, `moved-${ann}`);
      await rename(bob, ann);
      await frogbot.kv.releaseLock(locks[0]);
      await waitsForSessionLock(waiting);
      await frogbot.kv.releaseLock(locks[1]);
      const { status, token } = await waiting;

      expect(status).toBe(200);
      expect(await me(token)).toBe(ann);
    },
  );

  it('undoes the session of a login whose hook throws, without touching anyone else', async () => {
    const { token } = await login(ann);

    afterLogin = (email) => {
      if (email === ann) throw new Error('refused by a hook');
    };

    const [refused, other] = await Promise.all([login(ann), login(bob)]);

    expect(refused.status).toBe(500);
    expect(await me(token)).toBe(ann);
    expect(await me(other.token)).toBe(bob);

    const stored = await frogbot.db.findOne<{ id: string | number; sessions?: unknown[] }>({
      collection: 'people',
      where: { id: { equals: ids[ann] } },
    });

    expect(stored?.sessions).toHaveLength(1);
  });

  it('creates one account when the same new person signs in several times at once', async () => {
    const email = `new-${sequence}@example.com`;
    const answers = await Promise.all(
      [email, email.toUpperCase(), email, email].map((name) =>
        post('vouched', { body: { email: name } }),
      ),
    );

    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200, 200]);
    expect(await count(email)).toBe(1);
  });

  it('keeps an account another sign-in is using when the sign-in that created it is refused', async () => {
    for (let round = 0; round < 5; round++) {
      const email = `refused-${sequence}-${round}@example.com`;

      const [, kept] = await Promise.all([
        post('vouched', { body: { email, refuse: true } }),
        post('vouched', { body: { email } }),
      ]);

      expect(kept.status).toBe(200);
      expect(await count(email)).toBe(1);
    }
  });

  it('lets one of several first sign-ins into an empty collection, and keeps collections apart', async () => {
    const answers = await Promise.all(
      [1, 2, 3].map((n) =>
        post('vouched', { body: { email: `first-${n}@example.com` }, slug: 'staff' }),
      ),
    );

    expect(answers.map(({ status }) => status).sort()).toEqual([200, 403, 403]);

    await createUser(ann, 'staff');
    const [person, staff] = await Promise.all([login(ann), login(ann, { slug: 'staff' })]);

    expect(await me(person.token)).toBe(ann);
    expect(await me(staff.token, 'staff')).toBe(ann);
  });
});
