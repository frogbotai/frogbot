import { describe, expect, it } from 'vitest';

import { buildConfig } from '../../../../packages/frogbot/src/config/build.js';
import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';
import { getPayloadConfig } from '../../../../packages/frogbot/src/exports/internal.js';

describe('hierarchy contents join', () => {
  it("leaves out Payload's contents join on folders", async () => {
    const config = await buildConfig({
      secret: 'test-secret',
      db: { defaultIDType: 'number', init: () => ({}) } as unknown as FrogBotConfig['db'],
      typescript: { autoGenerate: false },
      collections: [
        { slug: 'users', auth: true, fields: [] },
        { slug: 'files', file: true, fields: [] },
      ],
    });

    const folders = (await getPayloadConfig(config)).collections.find(
      ({ slug }) => slug === 'folders',
    );

    expect(folders).toBeDefined();
    expect(folders?.fields.map((field) => ('name' in field ? field.name : ''))).not.toContain(
      '_h_contents',
    );
    expect(folders?.flattenedFields.map(({ name }) => name)).not.toContain('_h_contents');
    expect(folders?.polymorphicJoins).toEqual([]);
  });
});
