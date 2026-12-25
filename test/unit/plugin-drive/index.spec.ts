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
});
