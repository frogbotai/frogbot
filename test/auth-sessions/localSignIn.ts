import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';

import type { RootAdminConfig } from '../../packages/frogbot/src/admin/types.js';
import type { CollectionConfig } from '../../packages/frogbot/src/collections/config/types.js';
import { buildConfig } from '../../packages/frogbot/src/config/build.js';
import { FrogBot } from '../../packages/frogbot/src/frogbot.js';
import { getTestDatabaseAdapter } from '../__helpers/shared/db/getTestDatabaseAdapter.js';

export const first = 'first@example.com';
export const named = 'named@example.com';
export const signInPath = '/api/frogbot/sign-in/local';
export const LOCAL = {
  host: 'localhost:3000',
  'x-forwarded-host': 'localhost:3000',
  'x-forwarded-for': '127.0.0.1',
};

export const DB = process.env.FROGBOT_DATABASE || 'sqlite';

let databaseDir: string;

export const config = async (
  name: string,
  autoLogin?: RootAdminConfig['autoLogin'],
  auth: CollectionConfig['auth'] = true,
) =>
  buildConfig({
    secret: 'auto-login-test-secret',
    db: await getTestDatabaseAdapter({
      sqlite: sqliteAdapter({ client: { url: `file:${join(databaseDir, `${name}.db`)}` } }),
    }),
    admin: {
      ...(autoLogin === undefined ? {} : { autoLogin }),
      autoRefresh: true,
      importMap: { autoGenerate: false },
      user: 'editors',
    },
    typescript: { autoGenerate: false },
    collections: [{ slug: 'editors', auth, fields: [] }],
  });

export const boot = async (
  name: string,
  autoLogin?: RootAdminConfig['autoLogin'],
  auth?: CollectionConfig['auth'],
) => {
  const instance = await new FrogBot().init({
    config: await config(name, autoLogin, auth),
    disableOnInit: true,
  });

  for (const email of [first, named]) {
    await instance.create({
      collection: 'editors',
      data: { email, password: 'auto-password' },
      overrideAccess: true,
    });
  }

  return instance;
};

export const request = (
  instance: FrogBot,
  path: string,
  { headers, method }: { headers?: Record<string, string>; method?: string } = {},
) =>
  instance.handleRequest(
    new Request(`http://localhost:3000${path}`, {
      headers: { ...LOCAL, ...headers },
      method,
      redirect: 'manual',
    }),
  );

export const tokenCookie = (response: Response) =>
  response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith('frogbot-token='))
    ?.split(';')[0];

export const me = async (instance: FrogBot, cookie?: string) => {
  const response = await request(instance, '/api/editors/me', {
    headers: cookie ? { cookie } : {},
  });

  return ((await response.json()) as { user: { email: string } | null }).user;
};

/** Gives the suite a scratch folder for its database and marks this process as run by the CLI. */
export function useLocalSignIn() {
  beforeAll(async () => {
    databaseDir = await mkdtemp(join(tmpdir(), 'frogbot-auto-login-'));
  });

  beforeEach(() => {
    vi.stubEnv('FROGBOT_LOCAL_SIGN_IN', '1');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  afterAll(async () => {
    await rm(databaseDir, { recursive: true, force: true });
  });
}
