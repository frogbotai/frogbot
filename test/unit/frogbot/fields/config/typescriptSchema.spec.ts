import { describe, expect, it } from 'vitest';

import { buildConfig } from '../../../../../packages/frogbot/src/config/build.js';
import type { FrogBotConfig } from '../../../../../packages/frogbot/src/config/types.js';
import { sanitizeVectorFields } from '../../../../../packages/frogbot/src/fields/config/sanitizeVector.js';
import type { Field } from '../../../../../packages/frogbot/src/fields/config/types.js';

const RENAMED = "'typescriptSchema' is now 'jsonSchema'. Rename it.";

const legacy: Field = {
  name: 'headerMode',
  type: 'select',
  options: [{ label: 'Hidden', value: 'hidden' }],
  typescriptSchema: [({ jsonSchema }: { jsonSchema: object }) => jsonSchema],
} as never;

function sanitizeAll(fields: Field[]) {
  return sanitizeVectorFields({ collection: 'pages', fields });
}

function makeConfig(overrides?: Partial<FrogBotConfig>): FrogBotConfig {
  return {
    secret: 'test-secret',
    db: {} as FrogBotConfig['db'],
    collections: [{ slug: 'users', auth: true, fields: [{ name: 'name', type: 'text' }] }],
    ...overrides,
  };
}

describe('typescriptSchema', () => {
  it('refuses a top-level field', () => {
    expect(() => sanitizeAll([legacy])).toThrow(
      `[frogbot] Field 'headerMode' in collection 'pages': ${RENAMED}`,
    );
  });

  it('refuses a field inside an array', () => {
    expect(() => sanitizeAll([{ name: 'rows', type: 'array', fields: [legacy] }])).toThrow(
      `[frogbot] Field 'rows.headerMode' in collection 'pages': ${RENAMED}`,
    );
  });

  it('refuses a field in a group inside tabs', () => {
    expect(() =>
      sanitizeAll([
        {
          type: 'tabs',
          tabs: [
            { label: 'Layout', fields: [{ name: 'header', type: 'group', fields: [legacy] }] },
          ],
        },
      ]),
    ).toThrow(`[frogbot] Field 'header.headerMode' in collection 'pages': ${RENAMED}`);
  });

  it('refuses a named tab', () => {
    expect(() =>
      sanitizeAll([
        {
          type: 'tabs',
          tabs: [
            {
              name: 'layout',
              label: 'Layout',
              fields: [{ name: 'title', type: 'text' }],
              typescriptSchema: [({ jsonSchema }: { jsonSchema: object }) => jsonSchema],
            } as never,
          ],
        },
      ]),
    ).toThrow(`[frogbot] Field 'layout' in collection 'pages': ${RENAMED}`);
  });

  it('names the block for a field in a block', () => {
    expect(() => sanitizeVectorFields({ block: 'hero', fields: [legacy] })).toThrow(
      `[frogbot] Field 'headerMode' in block 'hero': ${RENAMED}`,
    );
  });

  it('returns a field with only jsonSchema as the same object', () => {
    const input: Field = {
      name: 'snippet',
      type: 'code',
      jsonSchema: [({ jsonSchema }: { jsonSchema: object }) => jsonSchema],
    } as never;

    expect(sanitizeAll([input])[0]).toBe(input);
  });

  it('refuses a field in a collection a plugin adds', async () => {
    const config = makeConfig({
      plugins: [
        (config) => ({
          ...config,
          collections: [...config.collections, { slug: 'pages', fields: [legacy] }],
        }),
      ],
    });

    await expect(buildConfig(config)).rejects.toThrow(
      `[frogbot] Field 'headerMode' in collection 'pages': ${RENAMED}`,
    );
  });

  it('refuses a field in a config-level block', async () => {
    const config = makeConfig({ blocks: [{ slug: 'hero', fields: [legacy] }] });

    await expect(buildConfig(config)).rejects.toThrow(
      `[frogbot] Field 'headerMode' in block 'hero': ${RENAMED}`,
    );
  });
});
