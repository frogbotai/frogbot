import type { CollectionConfig, Endpoint } from 'frogbot';
import { buildConfig, frogbotError, readJSONObject } from 'frogbot';

import { createCoreConfig } from './core-context.js';

export const healthEndpoint: Endpoint = {
  path: '/health',
  method: 'get',
  handler: () => Response.json({ status: 'ok' }),
};

export const rootConfig = buildConfig({
  ...createCoreConfig(),
  endpoints: [
    {
      path: '/health',
      method: 'get',
      handler: () => Response.json({ status: 'ok' }),
    },
  ],
});

export const searchEndpoint: Endpoint = {
  path: '/search',
  method: 'post',
  handler: async (req) => {
    const url = new URL(req.url!);
    const limit = Number(url.searchParams.get('limit') ?? 10);

    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw frogbotError('request.invalid', {
        detail: '`limit` must be a whole number from 1 to 100.',
        fields: [{ path: 'limit', message: 'Must be a whole number from 1 to 100.' }],
      });
    }

    const { query } = await readJSONObject(req);

    if (query !== undefined && typeof query !== 'string') {
      throw frogbotError('request.invalid', '`query` must be a string.');
    }

    const result = await req.frogbot.find({
      collection: 'posts',
      where: query ? { title: { contains: query } } : undefined,
      limit,
      overrideAccess: false,
      req,
      user: req.user,
    });

    return Response.json(result);
  },
};

export const Orders: CollectionConfig = {
  slug: 'orders',
  fields: [{ name: 'status', type: 'text' }],
  endpoints: [
    {
      path: '/:id/tracking',
      method: 'get',
      handler: ({ routeParams }) => {
        return Response.json({ orderID: routeParams?.id });
      },
    },
  ],
};

export const accountEndpoint: Endpoint = {
  path: '/account',
  method: 'get',
  handler: (req) => {
    if (!req.user) throw frogbotError('auth.unauthenticated');

    return Response.json({ user: req.user });
  },
};
