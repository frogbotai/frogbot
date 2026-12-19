import type * as PayloadModule from 'payload';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CollectionConfig } from '../../../../packages/frogbot/src/collections/config/types.js';
import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';
import type { FrogBot } from '../../../../packages/frogbot/src/frogbot.js';
import { registerFrogBotInstance } from '../../../../packages/frogbot/src/instanceRegistry.js';
import type { Plugin } from '../../../../packages/frogbot/src/plugin.js';

vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof PayloadModule>()),
  buildConfig: vi.fn((config: Record<string, unknown>) =>
    Promise.resolve({ globals: [], ...config }),
  ),
  handleEndpoints: vi.fn(),
}));

vi.mock('../../../../packages/frogbot/src/getFrogBot.js', () => ({
  getCachedFrogBot: vi.fn(() => null),
  seedFrogBotCache: vi.fn(),
}));

const { buildConfig } = await import('../../../../packages/frogbot/src/config/build.js');
const { definePlugin } = await import('../../../../packages/frogbot/src/definePlugin.js');

function makeConfig(overrides?: Partial<FrogBotConfig>): FrogBotConfig {
  return {
    secret: 'test-secret',
    db: {} as FrogBotConfig['db'],
    collections: [{ slug: 'users', auth: true, fields: [{ name: 'name', type: 'text' }] }],
    ...overrides,
  };
}

describe('frogbot buildConfig', () => {
  describe('validation', () => {
    it('rejects a missing `secret`', async () => {
      const config = makeConfig({ secret: '' });

      await expect(buildConfig(config)).rejects.toThrowError(
        '[frogbot] `secret` is required and must be a string.',
      );
    });

    it('rejects a non-string `secret`', async () => {
      const config = makeConfig({ secret: 123 as unknown as string });

      await expect(buildConfig(config)).rejects.toThrowError(
        '[frogbot] `secret` is required and must be a string.',
      );
    });

    it('rejects a missing `db`', async () => {
      const config = makeConfig({
        db: undefined as unknown as FrogBotConfig['db'],
      });

      await expect(buildConfig(config)).rejects.toThrowError(
        '[frogbot] `db` is required. Pass a database adapter.',
      );
    });

    it('rejects a non-array `collections`', async () => {
      const config = makeConfig({
        collections: 'nope' as unknown as CollectionConfig[],
      });

      await expect(buildConfig(config)).rejects.toThrowError(
        '[frogbot] `collections` is required and must be an array.',
      );
    });

    it('rejects a `globals` key with a `[frogbot]` error', async () => {
      const config = makeConfig() as unknown as Record<string, unknown>;
      config.globals = [{ slug: 'site', fields: [] }];

      await expect(buildConfig(config as unknown as FrogBotConfig)).rejects.toThrowError(
        '[frogbot] `globals` is not a FrogBot concept',
      );
    });

    it("rejects Payload's `localAPI` and points to `onInit`", async () => {
      const config = { ...makeConfig(), localAPI: [() => {}] } as unknown as FrogBotConfig;

      await expect(buildConfig(config)).rejects.toThrowError(
        "[frogbot] `localAPI` isn't a FrogBot option: FrogBot builds its own Local API. Run startup code in `onInit`, which gets the FrogBot instance.",
      );
    });

    it('rejects an empty `globals` list in the app config', async () => {
      const config = { ...makeConfig(), globals: [] } as unknown as FrogBotConfig;

      await expect(buildConfig(config)).rejects.toThrowError(
        '[frogbot] `globals` is not a FrogBot concept',
      );
    });
  });

  describe('plugin globals', () => {
    it('builds when a plugin returns an empty `globals` list', async () => {
      const pluginOutput = { ...makeConfig(), globals: [] } as unknown as FrogBotConfig;
      const plugin: Plugin = () => pluginOutput;

      const result = await buildConfig(makeConfig({ plugins: [plugin] }));
      const payloadConfig = await result._internal.payloadConfig;

      expect(payloadConfig.globals).toHaveLength(0);
      expect(pluginOutput).toHaveProperty('globals', []);
    });

    it('rejects a non-empty `globals` list returned by a plugin', async () => {
      const plugin: Plugin = (config) =>
        ({ ...config, globals: [{ slug: 'site', fields: [] }] }) as unknown as FrogBotConfig;

      await expect(buildConfig(makeConfig({ plugins: [plugin] }))).rejects.toThrowError(
        '[frogbot] `globals` is not a FrogBot concept',
      );
    });
  });

  describe('plugin pipeline', () => {
    it('runs plugins serially in array order, feeding each the previous output', async () => {
      const order: number[] = [];
      const plugin1: Plugin = (c) => {
        order.push(1);

        return { ...c, secret: c.secret + '-1' };
      };

      const plugin2: Plugin = (c) => {
        order.push(2);

        expect(c.secret).toBe('test-secret-1');

        return { ...c, secret: c.secret + '-2' };
      };

      const config = makeConfig({ plugins: [plugin1, plugin2] });
      await buildConfig(config);

      expect(order).toEqual([1, 2]);
    });

    it('supports async plugins', async () => {
      const asyncPlugin: Plugin = async (c) => {
        await Promise.resolve();

        return {
          ...c,
          collections: [...c.collections, { slug: 'added', fields: [] }],
        };
      };

      const config = makeConfig({ plugins: [asyncPlugin] });
      const result = await buildConfig(config);
      const slugs = result.collections.map((c) => c.slug);

      expect(slugs).toContain('added');
    });

    it('builds without a roles plugin', async () => {
      const unrelated: Plugin = (config) => config;

      await expect(buildConfig(makeConfig({ plugins: [unrelated] }))).resolves.toBeDefined();
    });

    it('surfaces a plugin failure as `[frogbot] plugin at index N failed: <msg>`', async () => {
      const config = makeConfig({
        plugins: [
          () => {
            throw new Error('plugin boom');
          },
        ],
      });

      await expect(buildConfig(config)).rejects.toThrowError(
        '[frogbot] plugin at index 0 failed: plugin boom',
      );
    });

    it('wraps the correct index for non-first plugin failures', async () => {
      const config = makeConfig({
        plugins: [
          (c) => c,
          (c) => c,
          () => {
            throw new Error('third died');
          },
        ],
      });

      await expect(buildConfig(config)).rejects.toThrowError(
        '[frogbot] plugin at index 2 failed: third died',
      );
    });

    it('runs plugins by `order`, lowest first, keeping list order for ties', async () => {
      const ran: string[] = [];

      const plugin = (name: string, order?: number): Plugin =>
        Object.assign(
          (c: FrogBotConfig) => {
            ran.push(name);

            return c;
          },
          { order },
        );

      await buildConfig(
        makeConfig({ plugins: [plugin('b', 10), plugin('a'), plugin('c', 10), plugin('d', 0)] }),
      );

      expect(ran).toEqual(['a', 'd', 'b', 'c']);
    });

    it('names a failing plugin by its slug', async () => {
      const boom = definePlugin({
        slug: 'plugin-boom',
        plugin: () => {
          throw new Error('boom');
        },
      });

      await expect(buildConfig(makeConfig({ plugins: [boom()] }))).rejects.toThrowError(
        '[frogbot] plugin "plugin-boom" failed: boom',
      );
    });

    it('passes `definePlugin` callbacks their options and the other plugins by slug', async () => {
      const seen: unknown[] = [];

      const first = definePlugin<{ collectionSlug: string }>({
        slug: 'plugin-first',
        plugin: ({ config }) => config,
      });

      const second = definePlugin({
        slug: 'plugin-second',
        order: 10,
        plugin: ({ config, plugins }) => {
          seen.push(plugins['plugin-first']?.options, Object.keys(plugins));

          return config;
        },
      });

      const plugins = [second(), first({ collectionSlug: 'keys' })];

      expect(plugins.map(({ slug, order }) => ({ slug, order }))).toEqual([
        { slug: 'plugin-second', order: 10 },
        { slug: 'plugin-first', order: undefined },
      ]);

      await buildConfig(makeConfig({ plugins }));

      expect(seen).toEqual([{ collectionSlug: 'keys' }, ['plugin-second', 'plugin-first']]);
    });

    it('plugin can add fields to a collection', async () => {
      const addField: Plugin = (c) => ({
        ...c,
        collections: c.collections.map((col) =>
          col.slug === 'users'
            ? {
                ...col,
                fields: [...col.fields, { name: 'createdBy', type: 'text' as const }],
              }
            : col,
        ),
      });

      const config = makeConfig({ plugins: [addField] });
      const result = await buildConfig(config);
      const payloadConfig = await result._internal.payloadConfig;
      const users = (payloadConfig as any).collections.find((c: any) => c.slug === 'users');
      const fieldNames = users.fields.map((f: any) => f.name);

      expect(fieldNames).toContain('createdBy');
    });

    it('plugin can add new collections', async () => {
      const addCollection: Plugin = (c) => ({
        ...c,
        collections: [
          ...c.collections,
          {
            slug: 'audits',
            fields: [{ name: 'action', type: 'text' as const }],
          },
        ],
      });

      const config = makeConfig({ plugins: [addCollection] });
      const result = await buildConfig(config);
      const slugs = result.collections.map((c) => c.slug);

      expect(slugs).toContain('audits');
    });

    it('plugins append settings entries in pipeline order', async () => {
      const append =
        (path: string): Plugin =>
        (config) => ({
          ...config,
          settings: [
            ...(config.settings ?? []),
            { label: path, path, Component: `./settings/${path}#Page` },
          ],
        });

      const result = await buildConfig(
        makeConfig({
          settings: [{ label: 'Account', path: 'account', Component: './settings/Account#Page' }],
          plugins: [append('usage'), append('billing/invoices')],
        }),
      );

      expect(result.settings.map(({ path }) => path)).toEqual([
        'account',
        'usage',
        'billing/invoices',
      ]);
    });

    it('rejects an unknown icon name on a plugin-appended settings entry', async () => {
      const plugin: Plugin = (config) => ({
        ...config,
        settings: [
          ...(config.settings ?? []),
          { icon: 'robto', label: 'Usage', path: 'usage', Component: './settings/Usage#Page' },
        ],
      });

      await expect(buildConfig(makeConfig({ plugins: [plugin] }))).rejects.toThrowError(
        "[frogbot] Unknown admin icon 'robto'. Valid:",
      );
    });
  });

  describe('platform plugin', () => {
    afterEach(() => {
      vi.doUnmock('frogbot/platform-plugin');
      vi.unstubAllEnvs();
      vi.resetModules();
    });

    async function buildWith(platformPlugin: Plugin) {
      vi.resetModules();
      vi.doMock('frogbot/platform-plugin', () => ({ default: platformPlugin }));

      return (await import('../../../../packages/frogbot/src/config/build.js')).buildConfig;
    }

    it('runs once, after every app plugin, and sees the collections they added', async () => {
      const order: string[] = [];
      const platform = vi.fn<Plugin>((config) => {
        order.push(`platform:${config.collections.map(({ slug }) => slug).join(',')}`);

        return { ...config, custom: { ...config.custom, platformMarker: true } };
      });

      const addCollection: Plugin = (config) => {
        order.push('app');

        return {
          ...config,
          collections: [...config.collections, { slug: 'audits', fields: [] }],
        };
      };

      const build = await buildWith(platform);
      const result = await build(makeConfig({ plugins: [addCollection] }));

      expect(platform).toHaveBeenCalledTimes(1);
      expect(order).toEqual(['app', 'platform:users,audits']);
      expect((await result._internal.payloadConfig).custom).toMatchObject({
        platformMarker: true,
      });
    });

    it('runs the plugin registered by loadConfig instead of the bundled one', async () => {
      const bundled = vi.fn<Plugin>((config) => config);
      const registered = vi.fn<Plugin>((config) => config);

      const build = await buildWith(bundled);
      const { registerPlatformPlugin } =
        await import('../../../../packages/frogbot/src/config/platformPlugin.js');

      registerPlatformPlugin(registered);
      await build(makeConfig());

      expect(registered).toHaveBeenCalledTimes(1);
      expect(bundled).not.toHaveBeenCalled();
    });

    it('names the platform plugin when it fails', async () => {
      vi.stubEnv('FROGBOT_PLATFORM_PLUGIN', '@frogbotai/plugin-dojo');

      const build = await buildWith(() => {
        throw new Error('DOJO=1 but DOJO_R2_BUCKET is not set.');
      });

      await expect(build(makeConfig())).rejects.toThrowError(
        '[frogbot] platform plugin @frogbotai/plugin-dojo failed: DOJO=1 but DOJO_R2_BUCKET is not set.',
      );
    });

    describe('when the app lists a plugin with its slug', () => {
      const withSlug = (slug: string, plugin: Plugin = (config) => config) =>
        Object.assign(vi.fn<Plugin>(plugin), { slug });

      it('runs the listed plugin once and skips the platform plugin', async () => {
        const platform = withSlug('plugin-dojo');
        const listed = withSlug('plugin-dojo');

        const build = await buildWith(platform);
        await build(makeConfig({ plugins: [listed] }));

        expect(listed).toHaveBeenCalledTimes(1);
        expect(platform).not.toHaveBeenCalled();
      });

      it('still runs the platform plugin once when a listed plugin has another slug', async () => {
        const platform = withSlug('plugin-dojo');
        const other = withSlug('plugin-roles');

        const build = await buildWith(platform);
        await build(makeConfig({ plugins: [other] }));

        expect(other).toHaveBeenCalledTimes(1);
        expect(platform).toHaveBeenCalledTimes(1);
      });

      it('runs the platform plugin once when nothing is listed', async () => {
        const platform = withSlug('plugin-dojo');

        const build = await buildWith(platform);
        await build(makeConfig());

        expect(platform).toHaveBeenCalledTimes(1);
      });

      it('never skips a platform plugin without a slug', async () => {
        const platform = vi.fn<Plugin>((config) => config);

        const build = await buildWith(platform);
        await build(makeConfig({ plugins: [vi.fn<Plugin>((config) => config)] }));

        expect(platform).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe('sanitization passthrough', () => {
    it('defaults custom to {} like the docs and Payload', async () => {
      expect((await buildConfig(makeConfig())).custom).toEqual({});
    });

    it.each([
      [{}, 'members'],
      [{ admin: { user: 'staff' } }, 'staff'],
    ] as const)('resolves the admin user collection like Payload (%o)', async (admin, expected) => {
      const config = makeConfig({
        ...admin,
        collections: [
          { slug: 'posts', fields: [] },
          { slug: 'members', auth: true, fields: [] },
          { slug: 'staff', auth: true, fields: [] },
        ],
      });

      expect((await buildConfig(config)).admin.user).toBe(expected);
    });

    it('moves admin.settings collections out of Payload groups only with the FrogBot Settings view', async () => {
      const collections: CollectionConfig[] = [
        {
          slug: 'users',
          admin: { group: 'Team', settings: true },
          auth: true,
          fields: [{ name: 'name', type: 'text' }],
        },
        { slug: 'posts', fields: [{ name: 'title', type: 'text' }] },
      ];

      const readAdmin = async (config: FrogBotConfig) => {
        const payloadConfig = await (await buildConfig(config))._internal.payloadConfig;
        const find = (slug: string) =>
          payloadConfig.collections.find((collection) => collection.slug === slug)?.admin as
            Record<string, unknown> | undefined;

        return { posts: find('posts'), users: find('users') };
      };

      const builtIn = await readAdmin(makeConfig({ collections }));

      expect(builtIn.users).toMatchObject({ group: false, icon: 'people', settings: true });
      expect(builtIn.posts?.group).toBeUndefined();

      const replaced = await readAdmin(
        makeConfig({
          admin: { components: { views: { settings: { Component: './Mine#Mine' } } } },
          collections,
        }),
      );

      expect(replaced.users).toMatchObject({ group: 'Team', settings: true });
    });

    it('treats an explicit FrogBot Settings view as the FrogBot Settings view', async () => {
      const payloadConfig = await (
        await buildConfig(
          makeConfig({
            admin: {
              components: {
                views: {
                  settings: {
                    Component: '@frogbotai/ui/admin/rsc#SettingsView',
                    exact: false,
                    meta: { title: 'Preferences' },
                    path: '/settings',
                  },
                },
              },
            },
            collections: [
              {
                slug: 'users',
                admin: { group: 'Team', settings: true },
                auth: true,
                fields: [{ name: 'name', type: 'text' }],
              },
            ],
          }),
        )
      )._internal.payloadConfig;

      expect(
        payloadConfig.collections.find((collection) => collection.slug === 'users')?.admin,
      ).toMatchObject({ group: false });
    });

    it('runs onInit arrays sequentially and shares the FrogBot instance', async () => {
      const order: number[] = [];
      const config = makeConfig({
        onInit: [
          (frogbot) => {
            order.push(1);
            (frogbot as FrogBotWithState).state = 'ready';
          },
          (frogbot) => {
            expect((frogbot as FrogBotWithState).state).toBe('ready');

            order.push(2);
          },
        ],
      });

      const result = await buildConfig(config);
      await result.onInit?.({} as never);

      expect(order).toEqual([1, 2]);
    });

    it('stops an onInit array at the first failure and propagates it', async () => {
      const later = vi.fn();
      const result = await buildConfig(
        makeConfig({
          onInit: [
            () => {
              throw new Error('init failed');
            },
            later,
          ],
        }),
      );

      await expect(result.onInit?.({} as never)).rejects.toThrow('init failed');
      expect(later).not.toHaveBeenCalled();
    });

    it('accepts an empty onInit array as a no-op', async () => {
      const result = await buildConfig(makeConfig({ onInit: [] }));

      expect(result.onInit).toBeUndefined();
    });

    it('builds a minimal valid config and returns a FrogBotSanitizedConfig', async () => {
      const config = makeConfig();
      const result = await buildConfig(config);

      expect(result).toBeDefined();
      expect(result.collections).toBeDefined();
      expect(result._internal.payloadConfig).toBeInstanceOf(Promise);
    });

    it('FrogBot `plugins` key is not present in payload config', async () => {
      const config = makeConfig({ plugins: [(c) => c] });
      const result = await buildConfig(config);
      const payloadConfig = await result._internal.payloadConfig;

      expect((payloadConfig as any).plugins).toBeUndefined();
    });

    it('FrogBot `cli` key is not present in payload config', async () => {
      const result = await buildConfig(
        makeConfig({ cli: { commands: { hello: () => undefined } } }),
      );

      const payloadConfig = await result._internal.payloadConfig;

      expect(payloadConfig).not.toHaveProperty('cli');
    });

    it("never sends the engine's usage events", async () => {
      const result = await buildConfig(makeConfig({}));

      expect((await result._internal.payloadConfig).telemetry).toBe(false);
    });

    it('every user collection has a `beforeOperation` hook prepended in payload config', async () => {
      const config = makeConfig({
        collections: [
          { slug: 'users', auth: true, fields: [] },
          { slug: 'projects', fields: [] },
          { slug: 'assets', fields: [] },
        ],
      });

      const result = await buildConfig(config);
      const payloadConfig = await result._internal.payloadConfig;

      for (const col of (payloadConfig as any).collections) {
        expect(col.hooks?.beforeOperation?.length).toBeGreaterThan(0);
      }
    });

    it('users collection survives sanitize with auth intact', async () => {
      const config = makeConfig();
      const result = await buildConfig(config);
      const payloadConfig = await result._internal.payloadConfig;
      const users = (payloadConfig as any).collections.find((c: any) => c.slug === 'users');

      expect(users.auth).toBeTruthy();
    });

    it('adapts custom authentication strategies with FrogBot', async () => {
      const authenticate = vi.fn(() => ({ user: null }));
      const strategy = { name: 'custom', authenticate };
      const config = makeConfig({
        collections: [{ slug: 'users', auth: { strategies: [strategy] }, fields: [] }],
      });

      const result = await buildConfig(config);
      const payloadConfig = await result._internal.payloadConfig;
      const users = payloadConfig.collections.find((collection) => collection.slug === 'users')!;
      const adapted = users.auth.strategies[0];
      const payload = {};
      const frogbot = { config: result } as FrogBot;

      registerFrogBotInstance(payload, frogbot);

      await adapted.authenticate({ headers: new Headers(), payload: payload as never });

      expect(adapted.name).toBe(strategy.name);
      expect(adapted.authenticate).not.toBe(authenticate);
      expect(authenticate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ frogbot }));
      expect(strategy.authenticate).toBe(authenticate);
    });

    it('does not mutate the caller\u2019s input config object', async () => {
      const collections: CollectionConfig[] = [
        {
          slug: 'projects',
          fields: [{ name: 'title', type: 'text' }],
        },
        { slug: 'users', auth: true, fields: [] },
      ];

      const config = makeConfig({ collections });
      const snapshot = JSON.stringify(config);
      await buildConfig(config);

      expect(JSON.stringify(config)).toBe(snapshot);
    });
  });

  describe('edge cases', () => {
    it('works with zero plugins', async () => {
      const config = makeConfig({ plugins: [] });
      const result = await buildConfig(config);

      expect(result).toBeDefined();
    });

    it('works with no plugins key', async () => {
      const config = makeConfig();
      delete (config as any).plugins;
      const result = await buildConfig(config);

      expect(result).toBeDefined();
    });

    it('injects default collections for empty input', async () => {
      const config = makeConfig({ collections: [] });
      const result = await buildConfig(config);

      expect(result.collections.map((c) => c.slug)).toEqual(['frogbot-waitpoints']);

      const payloadConfig = await result._internal.payloadConfig;
      const users = payloadConfig.collections.find((collection) => collection.slug === 'users');

      expect(users?.admin?.useAsTitle).toBe('name');
      expect(users?.fields).toContainEqual(expect.objectContaining({ name: 'name', type: 'text' }));
    });
  });
});

type FrogBotWithState = { state?: string };
