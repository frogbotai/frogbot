import type * as PayloadModule from 'payload';
import { describe, expect, it, vi } from 'vitest';

import type { CollectionConfig } from '../../../../../packages/frogbot/src/collections/config/types.js';
import type { FrogBotConfig } from '../../../../../packages/frogbot/src/config/types.js';
import { avatarField } from '../../../../../packages/frogbot/src/fields/baseFields/avatar/index.js';
import { resolveAvatarFields } from '../../../../../packages/frogbot/src/fields/baseFields/avatar/resolve.js';
import { avatarSelect } from '../../../../../packages/frogbot/src/fields/baseFields/avatar/select.js';
import type { Field } from '../../../../../packages/frogbot/src/fields/config/types.js';

vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof PayloadModule>()),
  buildConfig: vi.fn((config: Record<string, unknown>) =>
    Promise.resolve({ globals: [], ...config }),
  ),
}));

const { sanitize } = await import('../../../../../packages/frogbot/src/config/sanitize.js');

const files = { slug: 'media' };

function users(fields: Field[], overrides: Partial<CollectionConfig> = {}): CollectionConfig {
  return { slug: 'users', auth: true, fields, ...overrides };
}

function request(transformers: unknown[] = []) {
  return {
    payload: { config: { routes: { api: '/api' }, serverURL: '', upload: { transformers } } },
  };
}

function names(collection: CollectionConfig | undefined): string[] {
  return (collection?.fields ?? []).map((field) => ('name' in field ? field.name : field.type));
}

describe('avatarField', () => {
  it('returns an images-only upload field named avatar, marked as the avatar kind', () => {
    const field = avatarField();

    expect(field).toMatchObject({
      name: 'avatar',
      type: 'upload',
      filterOptions: { mimeType: { contains: 'image/' } },
      admin: { custom: { frogbot: { kind: { type: 'avatar' } } } },
    });
  });

  it('passes upload field options through', () => {
    const access = { update: () => true };
    const field = avatarField({ name: 'photo', label: 'Photo', access, preview: 'large' });

    expect(field).toMatchObject({ name: 'photo', label: 'Photo', preview: 'large' });
    expect(field.access).toBe(access);
  });

  it.each(['relationTo', 'hasMany', 'minRows', 'maxRows', 'virtual'])('refuses %s', (key) => {
    expect(() => avatarField({ [key]: 'files' })).toThrow(
      `avatarField "avatar": ${key} is not supported`,
    );
  });
});

describe('resolveAvatarFields', () => {
  it('points the field at the files collection and adds a read-only avatarURL', () => {
    const [resolved] = resolveAvatarFields({ collections: [users([avatarField()])], files });

    expect(names(resolved)).toEqual(['avatar', 'avatarURL']);
    expect(resolved?.fields[0]).toMatchObject({ relationTo: 'media' });
    expect(resolved?.fields[1]).toMatchObject({
      type: 'text',
      virtual: true,
      admin: { hidden: true, readOnly: true },
    });
  });

  it.each([
    [{ url: '/a.png', thumbnailURL: '/a-thumb.png' }, '/a-thumb.png'],
    [{ url: '/a.png', thumbnailURL: null }, '/a.png'],
    [null, null],
  ])('reads avatarURL from a populated photo %j', async (avatar, expected) => {
    const [resolved] = resolveAvatarFields({ collections: [users([avatarField()])], files });
    const field = resolved?.fields[1] as {
      hooks: { afterRead: Array<(args: unknown) => unknown> };
    };

    expect(await field.hooks.afterRead[0]?.({ siblingData: { avatar }, req: request() })).toBe(
      expected,
    );
  });

  it.each<[string, string, string?, unknown[]?]>([
    [
      'asks for a small copy',
      '/api/media/file/a.jpg',
      '/api/media/file/a.jpg?width=128&height=128',
    ],
    [
      'keeps the storage prefix',
      '/api/media/file/a.jpg?prefix=team',
      '/api/media/file/a.jpg?prefix=team&width=128&height=128',
    ],
    ['leaves a file outside the app alone', 'https://cdn.test/a.jpg?sig=1', undefined],
    ['has nothing to resize with', '/api/media/file/a.jpg', undefined, []],
  ])('%s: %s', async (_case, url, small = url, transformers = [{ slug: 'sharp' }]) => {
    const [resolved] = resolveAvatarFields({ collections: [users([avatarField()])], files });
    const field = resolved?.fields[1] as {
      hooks: { afterRead: Array<(args: unknown) => unknown> };
    };

    expect(
      await field.hooks.afterRead[0]?.({
        siblingData: { avatar: { url } },
        req: request(transformers),
      }),
    ).toBe(small);
  });

  it('finds the field inside a row and keeps the row', () => {
    const row: Field = { type: 'row', fields: [{ name: 'name', type: 'text' }, avatarField()] };
    const [resolved] = resolveAvatarFields({ collections: [users([row])], files });

    expect(names(resolved)).toEqual(['row', 'avatarURL']);
    expect(resolved?.fields[0]).toMatchObject({ fields: [{}, { relationTo: 'media' }] });
  });

  it('finds the field inside an unnamed tab', () => {
    const tabs: Field = { type: 'tabs', tabs: [{ label: 'Profile', fields: [avatarField()] }] };
    const [resolved] = resolveAvatarFields({ collections: [users([tabs])], files });

    expect(names(resolved)).toEqual(['tabs', 'avatarURL']);
    expect(resolved?.fields[0]).toMatchObject({ tabs: [{ fields: [{ relationTo: 'media' }] }] });
  });

  it('leaves a collection without the field untouched', () => {
    const collection = users([{ name: 'name', type: 'text' }]);

    expect(resolveAvatarFields({ collections: [collection], files })[0]).toBe(collection);
  });

  it.each([
    ['there is no files collection', [users([avatarField()])], undefined, 'no files collection'],
    [
      'the collection is not auth',
      [users([avatarField()], { auth: undefined })],
      files,
      'goes on an auth collection',
    ],
    [
      'the collection has two',
      [users([avatarField(), avatarField({ name: 'photo' })])],
      files,
      'takes one avatarField, found avatar, photo',
    ],
    [
      'avatarURL is taken',
      [users([avatarField(), { name: 'avatarURL', type: 'text' }])],
      files,
      '"avatarURL" is already used',
    ],
  ])('throws when %s', (_case, collections, filesConfig, message) => {
    expect(() => resolveAvatarFields({ collections, files: filesConfig })).toThrow(message);
  });

  it.each<[string, Field]>([
    ['an array', { name: 'items', type: 'array', fields: [avatarField()] }],
    [
      'blocks',
      { name: 'layout', type: 'blocks', blocks: [{ slug: 'card', fields: [avatarField()] }] },
    ],
    ['a named group', { name: 'profile', type: 'group', fields: [avatarField()] }],
    ['a named tab', { type: 'tabs', tabs: [{ name: 'profile', fields: [avatarField()] }] }],
  ])('refuses the field in %s', (_case, container) => {
    expect(() => resolveAvatarFields({ collections: [users([container])], files })).toThrow(
      new Error(
        '[frogbot] avatarField "avatar" must be a top-level field of a collection; found in an array, blocks, group or named tab in collection "users"',
      ),
    );
  });

  it('refuses the field in a config block', () => {
    expect(() =>
      resolveAvatarFields({
        blocks: [{ slug: 'card', fields: [avatarField()] }],
        collections: [],
        files,
      }),
    ).toThrow(
      new Error(
        '[frogbot] avatarField "avatar" must be a top-level field of a collection; found in block "card"',
      ),
    );
  });
});

describe('sanitize', () => {
  const config = (overrides: Partial<FrogBotConfig> = {}): FrogBotConfig => ({
    secret: 'test-secret',
    db: {} as FrogBotConfig['db'],
    collections: [users([avatarField()]), { slug: 'media', file: true, upload: true, fields: [] }],
    ...overrides,
  });

  const build = (overrides: Partial<FrogBotConfig> = {}) =>
    sanitize(config(overrides))._internal.payloadConfig;

  it('defaults admin.avatar to initials', async () => {
    expect((await build()).admin?.avatar).toBe('default');
  });

  it("keeps the developer's admin.avatar", async () => {
    expect((await build({ admin: { avatar: 'gravatar' } })).admin?.avatar).toBe('gravatar');
  });

  it('resolves avatarField against the files collection', async () => {
    const usersCollection = (await build()).collections.find(({ slug }) => slug === 'users');

    expect(usersCollection?.fields).toContainEqual(
      expect.objectContaining({ name: 'avatar', relationTo: 'media' }),
    );
    expect(usersCollection?.fields).toContainEqual(
      expect.objectContaining({ name: 'avatarURL', virtual: true }),
    );
  });
});

describe('avatarSelect', () => {
  it('selects the avatar field and avatarURL', () => {
    expect(avatarSelect([{ name: 'name', type: 'text' }, avatarField({ name: 'photo' })])).toEqual([
      'photo',
      'avatarURL',
    ]);
  });

  it('finds it inside a row or an unnamed tab, not a named group', () => {
    const avatar = avatarField();

    expect(avatarSelect([{ type: 'row', fields: [avatar] }])).toEqual(['avatar', 'avatarURL']);
    expect(avatarSelect([{ type: 'tabs', tabs: [{ fields: [avatar] }] }])).toEqual([
      'avatar',
      'avatarURL',
    ]);
    expect(avatarSelect([{ name: 'profile', type: 'group', fields: [avatar] }])).toEqual([]);
  });

  it('selects nothing without one', () => {
    expect(avatarSelect([{ name: 'name', type: 'text' }])).toEqual([]);
    expect(avatarSelect(undefined)).toEqual([]);
  });
});
