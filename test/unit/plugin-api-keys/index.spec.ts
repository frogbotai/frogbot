import type { FrogBotConfig, Plugin } from 'frogbot';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { buildConfig } from '../../../packages/frogbot/src/config/build.js';
import { apiKeysPlugin } from '../../../packages/plugins/plugin-api-keys/src/index.js';
import {
  apiKeyMeHook,
  refuseRejectedApiKey,
} from '../../../packages/plugins/plugin-api-keys/src/strategy.js';

const db = {} as FrogBotConfig['db'];

describe('apiKeysPlugin', () => {
  it('provides a FrogBot plugin with zero configuration', async () => {
    const plugin = apiKeysPlugin();

    expectTypeOf(plugin).toMatchTypeOf<Plugin>();

    const config = {
      secret: 'test',
      db,
      collections: [{ slug: 'users', auth: true, fields: [] }],
    } as FrogBotConfig;

    const result = await plugin(config);

    expect(result.collections.map((collection) => collection.slug)).toEqual(['users', 'api-keys']);
    expect(result.collections[0]?.auth).toMatchObject({ strategies: [{ name: 'api-key' }] });
    expect(result.settings).toBeUndefined();
    expect(result.collections.at(-1)?.admin?.views).toEqual([
      expect.not.objectContaining({ components: expect.anything() }),
    ]);
    expect(result.collections.at(-1)?.admin?.components?.CreateButton).toEqual({
      path: '@frogbotai/plugin-api-keys/rsc#ApiKeysManagerServer',
      clientProps: { collectionSlug: 'api-keys' },
    });
  });

  it('leaves existing settings unchanged with a custom collection slug', async () => {
    const existing = { label: 'Usage', path: 'usage', Component: '@app/Usage' };
    const result = await apiKeysPlugin({ overrides: { slug: 'credentials' } })({
      secret: 'test',
      db,
      settings: [existing],
      collections: [{ slug: 'users', auth: true, fields: [] }],
    });

    expect(result.settings).toEqual([existing]);
    expect(result.collections.at(-1)).toMatchObject({
      slug: 'credentials',
      admin: { icon: 'key-round' },
    });
  });

  it.each([
    ['the only auth collection', undefined, [{ slug: 'accounts', auth: true, fields: [] }]],
    [
      '`admin.user` when there are several',
      'accounts',
      [
        { slug: 'customers', auth: true, fields: [] },
        { slug: 'accounts', auth: true, fields: [] },
      ],
    ],
  ])('gives the keys to %s', async (_name, user, collections) => {
    const result = await apiKeysPlugin()({
      secret: 'test',
      db,
      ...(user ? { admin: { user } } : {}),
      collections,
    });

    const keys = result.collections.find(({ slug }) => slug === 'api-keys');

    expect(keys?.fields).toContainEqual(
      expect.objectContaining({ name: 'owner', relationTo: 'accounts' }),
    );
  });

  it('appends to existing authentication strategies', async () => {
    const existing = { name: 'existing', authenticate: () => ({ user: null }) };
    const config = {
      secret: 'test',
      db,
      collections: [{ slug: 'users', auth: { strategies: [existing] }, fields: [] }],
    } as FrogBotConfig;

    const result = await apiKeysPlugin()(config);
    const users = result.collections[0];

    expect(
      typeof users?.auth === 'object' && users.auth.strategies?.map((strategy) => strategy.name),
    ).toEqual(['existing', 'api-key']);
  });

  it('appends the me hook to the auth collection only', async () => {
    const existing = () => undefined;
    const config = {
      secret: 'test',
      db,
      collections: [
        { slug: 'users', auth: true, hooks: { me: [existing] }, fields: [] },
        { slug: 'posts', fields: [] },
      ],
    } as FrogBotConfig;

    const result = await apiKeysPlugin()(config);

    expect(result.collections[0]?.hooks?.me).toEqual([existing, apiKeyMeHook]);
    expect(result.collections[1]?.hooks).toBeUndefined();
    expect(result.collections.at(-1)?.hooks?.me).toBeUndefined();
  });

  it('refuses rejected keys on every collection Payload builds, after every other plugin', async () => {
    const existing = () => undefined;
    const config = {
      secret: 'test',
      db,
      collections: [{ slug: 'users', auth: true, fields: [] }],
    } as FrogBotConfig;

    const result = await apiKeysPlugin()(config);
    const refuse = result._payloadPlugins?.at(-1);

    expect(refuse?.order).toBe(Number.MAX_SAFE_INTEGER);

    const built = await refuse?.({
      collections: [
        { slug: 'messages', fields: [] },
        { slug: 'posts', hooks: { beforeOperation: [existing] }, fields: [] },
      ],
    } as never);

    expect(built?.collections?.map((item) => item.hooks?.beforeOperation)).toEqual([
      [refuseRejectedApiKey],
      [refuseRejectedApiKey, existing],
    ]);
  });

  it('composes API key attribution into AI usage tracking', async () => {
    const existingHook = () => undefined;
    const config = {
      secret: 'test',
      db,
      collections: [
        { slug: 'users', auth: true, fields: [] },
        { slug: 'ai-usage', usageLog: true, fields: [{ name: 'team', type: 'text' }] },
      ],
      ai: {
        providers: { openai: { apiKey: 'test' } },
        hooks: { beforeOperation: [existingHook] },
      },
    } as FrogBotConfig;

    const result = await apiKeysPlugin({ overrides: { slug: 'credentials' } })(config);
    const marked = result.collections.filter((collection) => collection.usageLog === true);
    const field = marked[0]?.fields.find((item) => 'name' in item && item.name === 'apiKey');
    const hooks = result.ai?.hooks?.beforeOperation ?? [];
    const context: Record<string, unknown> = {};

    await hooks.at(-1)?.({
      req: { user: { _strategy: 'api-key', apiKeyId: 'key-9' } },
      context,
    } as never);

    expect(hooks[0]).toBe(existingHook);
    expect(context.usageFields).toEqual({ apiKey: 'key-9' });
    expect(marked).toHaveLength(1);
    expect(field).toMatchObject({
      type: 'relationship',
      relationTo: 'credentials',
      index: true,
    });
    expect(marked[0]?.fields).toContainEqual(expect.objectContaining({ name: 'team' }));
  });

  it('adds no usage attribution surfaces without AI', async () => {
    const config = {
      secret: 'test',
      db,
      collections: [{ slug: 'users', auth: true, fields: [] }],
    } as FrogBotConfig;

    const result = await apiKeysPlugin()(config);

    expect(result.collections.some((collection) => collection.usageLog === true)).toBe(false);
    expect(result.ai).toBeUndefined();
  });

  it('does not inject user policy fields', async () => {
    const config = {
      secret: 'test',
      db,
      collections: [{ slug: 'users', auth: true, fields: [] }],
    } as FrogBotConfig;

    const result = await apiKeysPlugin()(config);
    const users = result.collections.find(({ slug }) => slug === 'users');
    const keys = result.collections.find(({ slug }) => slug === 'api-keys');

    expect(users?.fields).toEqual([]);
    expect(keys?.fields.some((field) => 'name' in field && field.name === 'monthlyBudget')).toBe(
      false,
    );
  });

  it('adds API key usage attribution without policy hooks', async () => {
    const config = {
      secret: 'test',
      db,
      collections: [{ slug: 'users', auth: true, fields: [] }],
      ai: { providers: { openai: { apiKey: 'test' } } },
    } as FrogBotConfig;

    const result = await apiKeysPlugin()(config);
    const req = { user: { id: 'user-1', _strategy: 'api-key', apiKeyId: 'key-1' } };
    const context = {};
    await result.ai?.hooks?.beforeOperation?.at(-1)?.({ req, context } as never);

    expect(context).toEqual({ usageFields: { apiKey: 'key-1' } });
    expect(result.ai?.hooks?.beforeUpstream).toBeUndefined();
  });

  it('attributes a numeric API key id unchanged', async () => {
    const config = {
      secret: 'test',
      db,
      collections: [{ slug: 'users', auth: true, fields: [] }],
      ai: { providers: { openai: { apiKey: 'test' } } },
    } as FrogBotConfig;

    const result = await apiKeysPlugin()(config);
    const req = { user: { id: 1, _strategy: 'api-key', apiKeyId: 3 } };
    const context: Record<string, unknown> = {};

    await result.ai?.hooks?.beforeOperation?.at(-1)?.({ req, context } as never);

    expect(context.usageFields).toStrictEqual({ apiKey: 3 });
  });

  it('does not attribute an apiKeyId on a session login', async () => {
    const config = {
      secret: 'test',
      db,
      collections: [{ slug: 'users', auth: true, fields: [] }],
      ai: { providers: { openai: { apiKey: 'test' } } },
    } as FrogBotConfig;

    const result = await apiKeysPlugin()(config);
    const req = { user: { id: 1, _strategy: 'local-jwt', apiKeyId: 3 } };
    const context = {};

    await result.ai?.hooks?.beforeOperation?.at(-1)?.({ req, context } as never);

    expect(context).toEqual({});
  });

  it.each([null, {}])('does not attribute an API key id of %j', async (apiKeyId) => {
    const config = {
      secret: 'test',
      db,
      collections: [{ slug: 'users', auth: true, fields: [] }],
      ai: { providers: { openai: { apiKey: 'test' } } },
    } as FrogBotConfig;

    const result = await apiKeysPlugin()(config);
    const req = { user: { id: 1, _strategy: 'api-key', apiKeyId } };
    const context = {};

    await result.ai?.hooks?.beforeOperation?.at(-1)?.({ req, context } as never);

    expect(context).toEqual({});
  });

  it('rejects an unknown collection icon override at startup', async () => {
    const config = {
      secret: 'test',
      db: { defaultIDType: 'number' } as never,
      collections: [{ slug: 'users', auth: true, fields: [] }],
      plugins: [apiKeysPlugin({ overrides: { admin: { icon: 'key-rund' as never } } })],
    } as FrogBotConfig;

    await expect(buildConfig(config)).rejects.toThrowError(
      "[frogbot] Unknown admin icon 'key-rund'. Valid:",
    );
  });
});
