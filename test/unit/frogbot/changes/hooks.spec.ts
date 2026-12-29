import type { CollectionConfig } from 'payload';
import { describe, expect, it } from 'vitest';

import { withChangeHooks } from '../../../../packages/frogbot/src/changes/hooks.js';

const collection = (config: Partial<CollectionConfig>): CollectionConfig => ({
  fields: [],
  slug: 'tasks',
  ...config,
});

describe('withChangeHooks', () => {
  it('publishes an app collection and marks it live for the admin, keeping its own settings', () => {
    const own = () => undefined;

    const { admin, hooks } = withChangeHooks(
      collection({
        admin: { custom: { frogbot: { views: [] }, mine: true }, useAsTitle: 'title' },
        hooks: { afterChange: [own] },
      }),
    );

    expect(admin).toEqual({
      custom: { frogbot: { live: true, views: [] }, mine: true },
      useAsTitle: 'title',
    });
    expect(hooks?.afterChange).toEqual([expect.any(Function), own, expect.any(Function)]);
    expect(hooks?.afterDelete).toEqual([expect.any(Function)]);
  });

  it.each([
    collection({ custom: { frogbot: { internal: true } }, slug: 'usage-logs' }),
    collection({ slug: 'payload-jobs' }),
  ])('leaves $slug alone', (config) => {
    expect(withChangeHooks(config)).toBe(config);
  });
});
