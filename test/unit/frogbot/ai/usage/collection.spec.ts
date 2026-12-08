import { describe, expect, it } from 'vitest';

import {
  resolveUsageCollection,
  USAGE_LOGS_SLUG,
} from '../../../../../packages/frogbot/src/ai/usage/collection.js';
import type { FrogBotConfig } from '../../../../../packages/frogbot/src/config/types.js';

function makeConfig(overrides: Partial<FrogBotConfig> = {}): FrogBotConfig {
  return {
    secret: 'test',
    collections: [],
    ai: { providers: { openai: { apiKey: 'test' } } },
    ...overrides,
  } as FrogBotConfig;
}

describe('resolveUsageCollection', () => {
  it('accepts evaluation in default and marked usage collections', () => {
    const base = resolveUsageCollection(makeConfig()).collections.at(-1);
    const marked = resolveUsageCollection(
      makeConfig({ collections: [{ slug: 'ai-usage', usageLog: true, fields: [] }] }),
    ).collections[0];

    for (const collection of [base, marked]) {
      const operation = collection?.fields.find(
        (field) => 'name' in field && field.name === 'operation',
      );

      expect(operation).toMatchObject({
        type: 'select',
        options: expect.arrayContaining(['evaluate']),
      });
    }
  });

  it('makes costUSD a money field', () => {
    const base = resolveUsageCollection(makeConfig()).collections.at(-1);
    const marked = resolveUsageCollection(
      makeConfig({ collections: [{ slug: 'ai-usage', usageLog: true, fields: [] }] }),
    ).collections[0];

    for (const collection of [base, marked]) {
      const costUSD = collection?.fields.find(
        (field) => 'name' in field && field.name === 'costUSD',
      );

      expect(costUSD).toMatchObject({
        type: 'number',
        label: 'Cost (USD)',
        defaultValue: 0,
        required: true,
        admin: {
          components: {
            Cell: '@frogbotai/ui/admin#FieldCell',
            Field: '@frogbotai/ui/admin#MoneyField',
          },
          custom: { frogbot: { kind: { type: 'money', currency: 'USD', precision: 'auto' } } },
        },
      });
      expect(costUSD && 'jsonSchema' in costUSD && costUSD.jsonSchema).toHaveLength(1);
    }
  });

  it('caps clientUserId at the 256 characters /v1/messages accepts', () => {
    const base = resolveUsageCollection(makeConfig()).collections.at(-1);
    const field = base?.fields.find((f) => 'name' in f && f.name === 'clientUserId');

    expect(field).toMatchObject({ type: 'text', maxLength: 256 });
  });

  it('injects usage logs only when AI is configured', () => {
    expect(resolveUsageCollection(makeConfig()).collections.at(-1)?.slug).toBe(USAGE_LOGS_SLUG);
    expect(resolveUsageCollection(makeConfig({ ai: undefined })).collections).toEqual([]);
  });

  it('adds an indexed chat relationship when chat is enabled', () => {
    const collection = resolveUsageCollection(makeConfig(), 'chats').collections.at(-1);

    expect(collection?.fields).toContainEqual(
      expect.objectContaining({
        name: 'chat',
        type: 'relationship',
        relationTo: 'chats',
        index: true,
      }),
    );
  });

  it('merges a marked collection while protecting reserved fields', () => {
    const config = makeConfig({
      collections: [
        {
          slug: 'ai-usage',
          usageLog: true,
          fields: [{ name: 'team', type: 'text' }],
        },
      ],
    });

    const collection = resolveUsageCollection(config).collections.find(
      ({ slug }) => slug === 'ai-usage',
    );

    expect(collection?.fields).toContainEqual(expect.objectContaining({ name: 'team' }));
    expect(collection?.fields).toContainEqual(
      expect.objectContaining({ name: 'requestId', index: true }),
    );
  });

  it('resolves a marked custom collection slug', () => {
    const result = resolveUsageCollection(
      makeConfig({
        collections: [{ slug: 'ai-usage', usageLog: true, fields: [] }],
      }),
    );

    expect(result.slug).toBe('ai-usage');
    expect(result.collections).toHaveLength(1);
  });

  it('preserves custom read access on a marked collection', () => {
    const read = () => false as const;
    const result = resolveUsageCollection(
      makeConfig({
        collections: [
          {
            slug: 'ai-usage',
            usageLog: true,
            access: { read },
            fields: [],
          },
        ],
      }),
    );

    expect(result.collections[0]?.access?.read).toBe(read);
  });

  it('keeps unspecified write access denied', () => {
    const result = resolveUsageCollection(
      makeConfig({
        collections: [{ slug: 'ai-usage', usageLog: true, fields: [] }],
      }),
    );

    const access = result.collections[0]?.access;

    expect(access?.create?.({ req: {} } as never)).toBe(false);
    expect(access?.update?.({ req: {} } as never)).toBe(false);
    expect(access?.delete?.({ req: {} } as never)).toBe(false);
  });

  it('allows authenticated reads and denies anonymous requests by default', async () => {
    const result = resolveUsageCollection(makeConfig());
    const access = result.collections.at(-1)?.access;

    expect(await access?.read?.({ req: { user: { id: 'user-1' } } } as never)).toBe(true);
    expect(await access?.read?.({ req: { user: null } } as never)).toBe(false);
  });

  it('rejects reserved fields on a marked collection', () => {
    expect(() =>
      resolveUsageCollection(
        makeConfig({
          collections: [
            {
              slug: 'ai-usage',
              usageLog: true,
              fields: [{ name: 'requestId', type: 'text' }],
            },
          ],
        }),
      ),
    ).toThrow(
      "[frogbot] Field 'requestId' on collection 'ai-usage' is reserved by AI usage tracking.",
    );
  });

  it('rejects duplicate usage-log markers', () => {
    expect(() =>
      resolveUsageCollection(
        makeConfig({
          collections: [
            { slug: 'a', usageLog: true, fields: [] },
            { slug: 'b', usageLog: true, fields: [] },
          ],
        }),
      ),
    ).toThrow('[frogbot] Multiple collections marked `usageLog: true` (a, b). Mark exactly one.');
  });
});
