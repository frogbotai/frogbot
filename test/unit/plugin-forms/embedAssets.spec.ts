import type { FrogBotRequest } from 'frogbot';
import { describe, expect, it, vi } from 'vitest';

import { createEmbedEndpoints } from '../../../packages/plugins/plugin-forms/src/embed/endpoints.js';

describe('forms embed assets', () => {
  it('answers 404 and logs why when the plugin is not built', async () => {
    const error = vi.fn();

    const endpoint = createEmbedEndpoints({
      runtime: { targets: new Map() } as never,
      frameAncestors: "'none'",
      base: '/api/forms',
    }).find(({ path }) => path === '/embed/form.css')!;

    const request = {
      searchParams: new URLSearchParams(),
      frogbot: { logger: { error } },
    } as unknown as FrogBotRequest;

    expect((await endpoint.handler(request)).status).toBe(404);
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      '[plugin-forms] Could not read the embed assets; run the plugin build',
    );
  });
});
