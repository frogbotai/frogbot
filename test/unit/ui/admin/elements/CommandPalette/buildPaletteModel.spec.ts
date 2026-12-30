import type { SanitizedConfig, ServerProps } from 'payload';
import { describe, expect, it } from 'vitest';

import {
  buildPaletteModel,
  getReadGuardedPaths,
} from '../../../../../../packages/ui/src/admin/elements/CommandPalette/buildPaletteModel';

const i18n = {
  language: 'en',
  t: (key: string) =>
    ({
      'general:collections': 'Collections',
      'general:globals': 'Globals',
      'general:settings': 'Settings',
    })[key] ?? key,
} as ServerProps['i18n'];

type Permission = { create?: boolean; read?: boolean };

function permissionsFor(
  collections: Record<string, Permission>,
): NonNullable<ServerProps['permissions']> {
  return { collections, globals: { settings: { read: true } } } as unknown as NonNullable<
    ServerProps['permissions']
  >;
}

const lexical = (...paths: string[]) => ({
  lexical: { fields: paths.map((path) => ({ localized: false, path })) },
});

function collection(slug: string, extra: Record<string, unknown> = {}) {
  const label = slug.charAt(0).toUpperCase() + slug.slice(1);

  return {
    admin: {},
    custom: {},
    fields: [],
    label,
    labels: { plural: label, singular: label },
    slug,
    ...extra,
  };
}

function config(): SanitizedConfig {
  return {
    admin: { components: { navItems: [{ label: 'Home', path: '/control' }] } },
    collections: [
      collection('posts', {
        admin: { useAsTitle: 'title', listSearchableFields: ['title', 'slug'] },
        custom: {
          frogbot: {
            search: {
              vectors: { name: 'vectors', vector: { path: 'embedding' } },
              content: { name: 'content', ...lexical('title', 'body') },
              other: { name: 'other', ...lexical('title') },
            },
          },
        },
      }),
      collection('users', { admin: { group: 'Accounts' } }),
      collection('projects', { admin: { group: null, useAsTitle: 'name' } }),
      collection('secrets'),
      collection('guarded', {
        custom: { frogbot: { search: { content: { name: 'content', ...lexical('meta.note') } } } },
        fields: [
          {
            access: { read: () => true },
            fields: [{ name: 'note', type: 'text' }],
            name: 'meta',
            type: 'group',
          },
        ],
      }),
      collection('hidden'),
    ],
    globals: [{ admin: {}, label: 'Settings', slug: 'settings' }],
    routes: { admin: '/control' },
  } as unknown as SanitizedConfig;
}

const permissions = permissionsFor({
  guarded: { read: true },
  hidden: { create: true, read: true },
  posts: { create: true, read: true },
  projects: { read: true },
  secrets: { create: true, read: false },
  users: { create: true, read: true },
});

const visibleEntities = {
  collections: ['posts', 'users', 'projects', 'secrets', 'guarded'],
  globals: ['settings'],
};

describe('buildPaletteModel', () => {
  const model = buildPaletteModel({ config: config(), i18n, permissions, visibleEntities });

  it('lists rows in sidebar order, with create paths only where the user can create', () => {
    expect(model.rows).toEqual([
      { label: 'Home', path: '/control' },
      { label: 'Projects', path: '/control/collections/projects' },
      {
        createPath: '/control/collections/posts/create',
        label: 'Posts',
        path: '/control/collections/posts',
      },
      { label: 'Guarded', path: '/control/collections/guarded' },
      { label: 'Settings', path: '/control/globals/settings' },
      {
        createPath: '/control/collections/users/create',
        label: 'Users',
        path: '/control/collections/users',
      },
    ]);
  });

  it('keeps visible, readable collections in sidebar order with their title and index', () => {
    expect(model.collections).toEqual([
      { label: 'Projects', searchFields: ['name'], slug: 'projects', titleField: 'name' },
      {
        index: 'content',
        label: 'Posts',
        searchFields: ['title', 'slug'],
        slug: 'posts',
        titleField: 'title',
      },
      { label: 'Guarded', searchFields: ['id'], slug: 'guarded', titleField: 'id' },
      { label: 'Users', searchFields: ['id'], slug: 'users', titleField: 'id' },
    ]);
  });

  it('keeps the first navItem when it shares a collection path', () => {
    const withDuplicate = config();

    (withDuplicate.admin.components as { navItems: unknown[] }).navItems = [
      { label: 'All projects', path: '/control/collections/projects' },
    ];

    const result = buildPaletteModel({ config: withDuplicate, i18n, permissions, visibleEntities });

    expect(result.rows.filter(({ path }) => path === '/control/collections/projects')).toEqual([
      { label: 'All projects', path: '/control/collections/projects' },
    ]);

    expect(result.collections[0]?.slug).toBe('projects');
  });

  it('lists readable Settings collections after the sidebar pages', () => {
    const withSettings = config();
    const settingsView = { Component: '@frogbotai/ui/admin/rsc#SettingsView' };

    (withSettings.admin.components as { views?: unknown }).views = { settings: settingsView };

    withSettings.collections.push(
      collection('members', { admin: { group: false, settings: true } }) as never,
      collection('keys', { admin: { group: false, settings: true } }) as never,
    );

    const result = buildPaletteModel({
      config: withSettings,
      i18n,
      permissions: permissionsFor({
        ...permissions.collections,
        keys: { read: false },
        members: { create: true, read: true },
      }),
      visibleEntities: {
        ...visibleEntities,
        collections: [...visibleEntities.collections, 'members', 'keys'],
      },
    });

    expect(result.rows.slice(6)).toEqual([
      {
        createPath: '/control/collections/members/create',
        label: 'Members',
        path: '/control/collections/members',
      },
    ]);
    expect(result.collections.at(-1)?.slug).toBe('members');
  });

  it('lists the given Settings pages after Settings collections, with no create path', () => {
    const withSettings = config();

    (withSettings.admin.components as { views?: unknown }).views = {
      settings: { Component: '@frogbotai/ui/admin/rsc#SettingsView' },
    };

    withSettings.collections.push(
      collection('members', { admin: { group: false, settings: true } }) as never,
    );

    const result = buildPaletteModel({
      config: withSettings,
      i18n,
      permissions: permissionsFor({ ...permissions.collections, members: { read: true } }),
      settingsEntries: [
        { Component: '/Robot#Robot', label: 'Robot', path: 'robot' },
        { Component: '/Billing#Billing', label: { en: 'Billing' } as never, path: 'billing' },
      ],
      visibleEntities: {
        ...visibleEntities,
        collections: [...visibleEntities.collections, 'members'],
      },
    });

    expect(result.rows.slice(6)).toEqual([
      { label: 'Members', path: '/control/collections/members' },
      { label: 'Robot', path: '/control/settings/robot' },
      { label: 'Billing', path: '/control/settings/billing' },
    ]);
    expect(result.collections.map(({ slug }) => slug)).not.toContain('robot');
  });

  it('gives each row its own icon, or the sidebar fallback for its kind', () => {
    const withSettings = config();

    (withSettings.admin.components as { views?: unknown }).views = {
      settings: { Component: '@frogbotai/ui/admin/rsc#SettingsView' },
    };

    (withSettings.admin.components as { navItems: unknown[] }).navItems = [
      { icon: 'home', label: 'Home', path: '/control' },
    ];

    withSettings.collections.push(
      collection('members', { admin: { group: false, icon: 'users', settings: true } }) as never,
    );

    const result = buildPaletteModel({
      config: withSettings,
      i18n,
      permissions: permissionsFor({ ...permissions.collections, members: { read: true } }),
      renderIcon: (icon, fallback) => `${String(icon ?? '-')}/${fallback}`,
      settingsEntries: [{ Component: '/Robot#Robot', label: 'Robot', path: 'robot' }],
      visibleEntities: {
        ...visibleEntities,
        collections: [...visibleEntities.collections, 'members'],
      },
    });

    expect(result.rows.map(({ icon, label }) => [label, icon])).toEqual([
      ['Home', 'home/collection'],
      ['Projects', '-/collection'],
      ['Posts', '-/collection'],
      ['Guarded', '-/collection'],
      ['Settings', '-/collection'],
      ['Users', '-/collection'],
      ['Members', 'users/collection'],
      ['Robot', '-/entry'],
    ]);
  });

  it('leaves rows without an icon when no renderer is given', () => {
    expect(model.rows.some((row) => 'icon' in row)).toBe(false);
  });
});

describe('getReadGuardedPaths', () => {
  it('marks guarded fields, their descendants and fields under guarded tabs', () => {
    const guarded = getReadGuardedPaths([
      { access: { read: () => true }, name: 'secret', type: 'text' },
      { name: 'open', type: 'text' },
      {
        type: 'row',
        fields: [{ access: { read: () => true }, name: 'inRow', type: 'text' }],
      },
      {
        type: 'tabs',
        tabs: [
          {
            access: { read: () => true },
            fields: [{ name: 'body', type: 'text' }],
            name: 'details',
          },
          { fields: [{ name: 'summary', type: 'text' }], label: 'Unnamed' },
        ],
      },
    ] as never);

    expect([...guarded].sort()).toEqual(['details.body', 'inRow', 'secret']);
  });
});
