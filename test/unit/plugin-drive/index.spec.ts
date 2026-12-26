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

  it('leaves the stored text out of files populated in REST responses only, unless asked for', async () => {
    const collectionsOf = async (files: object[] = []) => {
      const { collections } = await drivePlugin()({
        secret: 'test',
        db: {} as FrogBotConfig['db'],
        collections: [{ slug: 'users', auth: true, fields: [] }, ...files] as never,
      });

      return collections;
    };

    const run = async (
      { hooks }: { hooks?: { beforeOperation?: unknown[] } },
      incoming: { overrideAccess?: boolean; populate?: object; select?: object },
      payloadAPI = 'REST',
    ) => {
      let args: unknown = incoming;

      for (const hook of (hooks?.beforeOperation ?? []) as ((input: object) => unknown)[]) {
        const { overrideAccess } = incoming;

        args =
          (await hook({ args, overrideAccess, operation: 'read', req: { payloadAPI } })) ?? args;
      }

      return args;
    };

    const collections = await collectionsOf();
    const users = collections.find(({ slug }) => slug === 'users')!;
    const files = collections.find(({ slug }) => slug === 'files')!;

    expect(await run(users, {})).toEqual({ populate: { files: { text: false } } });
    expect(await run(users, { populate: { files: { text: true }, tags: { name: true } } })).toEqual(
      {
        populate: { files: { text: true }, tags: { name: true } },
      },
    );
    expect(await run(users, { overrideAccess: false })).toEqual({ overrideAccess: false });
    expect(await run(users, { overrideAccess: true })).toEqual({ overrideAccess: true });
    expect(await run(users, {}, 'GraphQL')).toEqual({});
    expect(await run(users, {}, 'local')).toEqual({});

    const local = { overrideAccess: false };

    expect(await run(files, { ...local, select: { text: false, deletedAt: true } })).toEqual({
      ...local,
      select: { text: false },
    });
    expect(await run(files, { ...local, select: { text: true, deletedAt: true } })).toEqual({
      ...local,
      select: { text: true, deletedAt: true },
    });

    for (const own of [{ select: () => ({}) }, { defaultPopulate: { filename: true } }]) {
      const [custom] = await collectionsOf([
        { slug: 'files', file: true, upload: true, fields: [], ...own },
      ]);

      expect(await run(custom, {})).toEqual({});
    }
  });
});
