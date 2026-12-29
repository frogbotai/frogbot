import { fromJsonSchema } from '@modelcontextprotocol/server';
import { describe, expect, it, vi } from 'vitest';

import { buildConfig } from '../../../packages/frogbot/src/config/build.js';
import { authorizeMcp } from '../../../packages/plugins/plugin-mcp/src/access.js';
import { mcpPlugin } from '../../../packages/plugins/plugin-mcp/src/index.js';
import { AUTH_TOOLS, COLLECTION_TOOLS } from '../../../packages/plugins/plugin-mcp/src/tools.js';

type PluginConfig = Parameters<typeof authorizeMcp>[0]['pluginConfig'];

type Item = PluginConfig['items'][number];

type CollectionItem = Extract<Item, { type: 'collectionTool' }>;

type StandardInput = Extract<
  NonNullable<CollectionItem['tool']['input']>,
  { '~standard': unknown }
>;

const slugsFor = vi.hoisted(
  () =>
    new Map<unknown, string[]>([
      ['ann', ['users', 'media', 'files']],
      ['bob', ['files']],
      ['cat', []],
    ]),
);

vi.mock('@payloadcms/plugin-mcp/internal', () => ({
  filterMCPItems: ({ items, req }: { items: Item[]; req: { user?: { id: string } } }) =>
    Promise.resolve(
      items.filter(
        (item) =>
          item.type !== 'collectionTool' ||
          slugsFor.get(req.user?.id)?.includes(item.collectionSlug),
      ),
    ),
}));

async function setup() {
  const auth = Object.fromEntries(Object.keys(AUTH_TOOLS).map((name) => [name, true]));

  const config = await buildConfig({
    secret: 'test-secret',
    db: { defaultIDType: 'number' } as never,
    collections: [
      { slug: 'users', auth: true, trash: true, versions: true, fields: [] },
      { slug: 'media', upload: true, fields: [] },
      { slug: 'files', upload: true, fields: [] },
    ],
    plugins: [mcpPlugin({ collections: { users: { tools: auth } } })],
  });

  const { plugins } = await config._internal.payloadConfig;
  const { sanitizedOptions: pluginConfig } = plugins?.find(
    ({ slug }) => slug === '@payloadcms/plugin-mcp',
  ) as unknown as { sanitizedOptions: PluginConfig };

  const itemsFor = async (id: string) => {
    const frogbot = {
      auth: () => Promise.resolve({ user: { id, collection: 'users' } }),
      collections: Object.fromEntries(
        ['users', 'media', 'files'].map((slug) => [slug, { slug, config: {} }]),
      ),
    };

    const { items } = await authorizeMcp({
      pluginConfig,
      req: { headers: new Headers(), frogbot } as never,
    });

    return items.filter((item) => item.type === 'collectionTool');
  };

  return { itemsFor, pluginConfig };
}

const inputOf = ({ tool }: CollectionItem) => tool.input as StandardInput;

const schemaOf = (input: StandardInput) =>
  input['~standard'].jsonSchema.input({ target: 'draft-2020-12' });

const named = (items: Item[], name: string) =>
  items.filter((item): item is CollectionItem => item.mcpName === name);

function payloadInput(input: StandardInput): StandardInput {
  const schema = schemaOf(input) as { properties?: object; required?: string[] };

  return fromJsonSchema({
    ...schema,
    type: 'object',
    properties: {
      ...schema.properties,
      slug: { type: 'string', description: 'The target slug.' },
    },
    required: Array.from(new Set(['slug', ...(schema.required ?? [])])),
  });
}

const values = [undefined, null, '', 'media', 'nope', 0, 12, -1, 1.5, 1e20, true, {}, []];

function randomInput(seed: number): Record<string, unknown> {
  const keys = ['slug', 'docPrefix', 'filename', 'filesize', 'mimeType', 'extra'];
  const valid = { slug: 'media', filename: 'a.png', filesize: 12, mimeType: 'image/png' };
  const input: Record<string, unknown> = { ...valid };
  let state = seed;

  const next = (max: number) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;

    return Math.floor((state / 2_147_483_648) * max);
  };

  for (let change = next(4); change > 0; change -= 1) {
    const key = keys[next(keys.length)];

    if (next(3) === 0) delete input[key];
    else input[key] = values[next(values.length)];
  }

  return input;
}

describe('collection tool inputs', () => {
  it('all have slug, so Payload has none to rebuild on each request', async () => {
    const { itemsFor } = await setup();
    const items = await itemsFor('ann');

    expect(new Set(items.map(({ mcpName }) => mcpName))).toEqual(
      new Set([...Object.values(COLLECTION_TOOLS), ...Object.values(AUTH_TOOLS)]),
    );
    expect(
      items
        .filter((item) => !(schemaOf(inputOf(item)).properties as { slug?: unknown }).slug)
        .map(({ mcpName }) => mcpName),
    ).toEqual([]);
  });

  it('reuse one upload input across requests and people, who still get only their collections', async () => {
    const { itemsFor } = await setup();
    const name = COLLECTION_TOOLS.getUploadInstructions;
    const ann = named(await itemsFor('ann'), name);
    const annAgain = named(await itemsFor('ann'), name);
    const bob = named(await itemsFor('bob'), name);

    expect(ann.map(({ collectionSlug }) => collectionSlug)).toEqual(['media', 'files']);
    expect(bob.map(({ collectionSlug }) => collectionSlug)).toEqual(['files']);
    expect(named(await itemsFor('cat'), name)).toEqual([]);
    expect(new Set([...ann, ...annAgain, ...bob].map(inputOf)).size).toBe(1);
  });

  it('describe and check the same input Payload builds', async () => {
    const { itemsFor, pluginConfig } = await setup();
    const items = await itemsFor('ann');

    for (const name of [COLLECTION_TOOLS.getUploadInstructions, ...Object.values(AUTH_TOOLS)]) {
      const [source] = named(pluginConfig.items, name);
      const [item] = named(items, name);
      const expected = payloadInput(inputOf(source));

      expect(JSON.stringify(schemaOf(inputOf(item)))).toBe(JSON.stringify(schemaOf(expected)));

      for (let seed = 1; seed <= 300; seed += 1) {
        const input = randomInput(seed);

        expect(await inputOf(item)['~standard'].validate(input)).toEqual(
          await expected['~standard'].validate(input),
        );
      }
    }
  });
});
