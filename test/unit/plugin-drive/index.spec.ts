import type { CollectionConfig, FrogBotConfig } from 'frogbot';
import { describe, expect, it } from 'vitest';

import { drivePlugin } from '../../../packages/plugins/plugin-drive/src/index.js';

describe('drivePlugin', () => {
  it("points sharing at the app's only auth collection, whatever its slug", async () => {
    const members: CollectionConfig = { slug: 'members', auth: true, fields: [] };

    const { collections } = await drivePlugin()({
      secret: 'test',
      db: {} as FrogBotConfig['db'],
      collections: [members],
    });

    const people = collections
      .filter(({ slug }) => slug === 'files' || slug === 'folders')
      .flatMap(({ fields }) =>
        fields.flatMap((field) =>
          field.type === 'relationship' && ['owner', 'viewers', 'editors'].includes(field.name)
            ? [field.relationTo]
            : [],
        ),
      );

    expect(people).toEqual(Array(6).fill('members'));
  });

  it('leaves the stored text out of files populated in other records, unless asked for', async () => {
    const { collections } = await drivePlugin()({
      secret: 'test',
      db: {} as FrogBotConfig['db'],
      collections: [{ slug: 'users', auth: true, fields: [] }],
    });

    const hooks = collections.find(({ slug }) => slug === 'files')?.hooks?.beforeOperation ?? [];

    const selectOf = async (incoming: object, operation = 'read', collection = {}) => {
      let args: unknown = incoming;

      for (const hook of hooks) {
        args = (await hook({ args, collection, operation, req: { context: {} } } as never)) ?? args;
      }

      return (args as { select?: unknown }).select;
    };

    expect(await selectOf({ currentDepth: 2 })).toEqual({ text: false });
    expect(await selectOf({ currentDepth: 2, select: { text: true } })).toEqual({ text: true });
    expect(await selectOf({})).toBeUndefined();
    expect(await selectOf({ currentDepth: 0 })).toBeUndefined();
    expect(await selectOf({ currentDepth: 2 }, 'update')).toBeUndefined();
    expect(await selectOf({ currentDepth: 2 }, 'read', { select: () => ({}) })).toBeUndefined();
  });
});
