import { describe, expect, it } from 'vitest';

import { saveTarget } from '../../../packages/plugins/plugin-ai-media/src/files.js';

function ctxWith(config: Record<string, unknown>) {
  return {
    overrideAccess: true,
    agent: { chatId: 1 },
    req: {
      frogbot: {
        collections: { media: { config: { slug: 'media', upload: true, ...config } } },
        config: { chat: { enabled: true, assetsSlug: 'frogbot-chat-assets' } },
      },
    },
  } as never;
}

describe('saveTarget', () => {
  it('leaves a required field a hook fills to the save', async () => {
    const ctx = ctxWith({
      hooks: {
        beforeOperation: [
          ({ args }: { args: { data: Record<string, unknown> } }) => {
            args.data.owner = 1;

            return args;
          },
        ],
      },
      fields: [{ name: 'owner', type: 'text', required: true }],
    });

    await expect(saveTarget(ctx, { collection: 'media' }, {})).resolves.toMatchObject({
      kind: 'collection',
    });
  });

  it('leaves a required field Payload skips by its condition to the save', async () => {
    const ctx = ctxWith({
      fields: [
        { name: 'kind', type: 'text' },
        { name: 'credit', type: 'text', required: true, admin: { condition: () => false } },
      ],
    });

    await expect(saveTarget(ctx, { collection: 'media' }, {})).resolves.toMatchObject({
      kind: 'collection',
    });
  });
});
