import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { generateImportMap } from '../../../../packages/frogbot/src/bin/generateImportMap/index.js';
import { sanitizeCollection } from '../../../../packages/frogbot/src/collections/config/sanitize.js';
import type { CollectionConfig } from '../../../../packages/frogbot/src/collections/config/types.js';
import { buildConfig } from '../../../../packages/frogbot/src/config/build.js';
import { rewriteComponentPaths } from '../../../../packages/frogbot/src/config/rewriteComponentPaths.js';
import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';
import { getPayloadConfig } from '../../../../packages/frogbot/src/exports/internal.js';

const BUILT_IN = '@frogbotai/ui/admin/rsc#CollectionIcon';

async function payloadConfigFor(collections: FrogBotConfig['collections']) {
  const built = await buildConfig({
    secret: 'test-secret',
    db: { defaultIDType: 'number', init: () => ({}) } as unknown as FrogBotConfig['db'],
    typescript: { autoGenerate: false },
    collections,
  });

  return getPayloadConfig(built);
}

const iconOf = (config: Awaited<ReturnType<typeof payloadConfigFor>>, slug: string): unknown =>
  config.collections.find((collection) => collection.slug === slug)?.admin.components?.Icon;

describe("a collection's icon", () => {
  it('fills the icon slot from admin.icon, with the people default and nothing without an icon', async () => {
    const config = await payloadConfigFor([
      { slug: 'members', auth: true, fields: [] },
      { slug: 'projects', admin: { icon: 'briefcase' }, fields: [] },
      { slug: 'notes', admin: { icon: './src/NotesIcon#NotesIcon' }, fields: [] },
      { slug: 'plain', fields: [] },
    ]);

    expect(iconOf(config, 'members')).toEqual({ path: BUILT_IN, clientProps: { icon: 'people' } });
    expect(iconOf(config, 'projects')).toEqual({
      path: BUILT_IN,
      clientProps: { icon: 'briefcase' },
    });
    expect(iconOf(config, 'notes')).toBe('./src/NotesIcon#NotesIcon');
    expect(iconOf(config, 'plain')).toBeUndefined();
  });

  it('gives the users collection FrogBot adds the people icon', async () => {
    const config = await payloadConfigFor([{ slug: 'posts', fields: [] }]);

    expect(iconOf(config, 'users')).toEqual({ path: BUILT_IN, clientProps: { icon: 'people' } });
  });

  it('keeps a component object as is', () => {
    const icon = { path: './src/Icon#Icon', clientProps: { tone: 'warm' } };
    const collection = sanitizeCollection({ slug: 'notes', admin: { icon }, fields: [] }, vi.fn(), {
      resolveFrogBot: vi.fn(),
    });

    expect(collection.admin?.components?.Icon).toEqual(icon);
  });

  it('stops startup when a collection sets admin.components.Icon', () => {
    expect(() =>
      sanitizeCollection(
        {
          slug: 'notes',
          admin: { components: { Icon: './src/Icon#Icon' } },
          fields: [],
        } as unknown as CollectionConfig,
        vi.fn(),
        { resolveFrogBot: vi.fn() },
      ),
    ).toThrow(
      "[frogbot] Collection 'notes' admin.components.Icon isn't a FrogBot option: set admin.icon to a built-in icon name or a component path. See https://docs.frogbot.ai/admin/admin-navigation#collection-icons-and-placement.",
    );
  });

  it('lists the built-in icon component in the generated import map', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'frogbot-importmap-collection-icon-'));
    onTestFinished(() => rm(dir, { force: true, recursive: true }));

    const config = await payloadConfigFor([
      { slug: 'users', auth: true, fields: [] },
      { slug: 'notes', admin: { icon: './src/NotesIcon#NotesIcon' }, fields: [] },
    ]);

    rewriteComponentPaths(config);
    config.admin.importMap.baseDir = dir;
    config.admin.importMap.importMapFile = join(dir, 'importMap.js');

    await generateImportMap(config);

    const importMap = await readFile(join(dir, 'importMap.js'), 'utf-8');

    expect(importMap).toContain(`'${BUILT_IN}':`);
    expect(importMap).toContain("'./src/NotesIcon#NotesIcon':");
  });

  it.each([
    ['hierarchy', { hierarchy: { parentFieldName: 'parent' } }],
    ['tags', { tags: true }],
    ['folders', { folders: true }],
  ])('emits no Payload path for a %s collection without admin.icon', async (_, option) => {
    const dir = await mkdtemp(join(tmpdir(), 'frogbot-importmap-default-icon-'));
    onTestFinished(() => rm(dir, { force: true, recursive: true }));

    const config = await payloadConfigFor([
      { slug: 'users', auth: true, fields: [] },
      { slug: 'categories', ...option, fields: [] },
    ]);

    config.admin.importMap.baseDir = dir;
    config.admin.importMap.importMapFile = join(dir, 'importMap.js');

    await generateImportMap(config);

    const importMap = await readFile(join(dir, 'importMap.js'), 'utf-8');

    expect(importMap.split('\n').filter((line) => line.includes('@payloadcms'))).toEqual([]);
  });
});
