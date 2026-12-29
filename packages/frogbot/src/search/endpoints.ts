import type { Endpoint } from '../endpoints/types.js';
import type { FrogBotRequest } from '../types/request.js';
import { readJSONObject } from '../utilities/request.js';
import { searchInvalid } from './errors.js';
import type { SearchManyOptions, SearchOptions } from './types.js';

type SearchBody = Omit<SearchOptions, 'collection' | 'overrideAccess' | 'req'>;

type SearchManyBody = Omit<SearchManyOptions, 'overrideAccess' | 'req'>;

const searchBodyKeys = new Set<string>([
  'candidates',
  'depth',
  'draft',
  'fallbackLocale',
  'index',
  'limit',
  'locale',
  'populate',
  'query',
  'select',
  'where',
] satisfies (keyof SearchBody)[]);

const searchManyBodyKeys = new Set<string>([
  'collections',
  'draft',
  'fallbackLocale',
  'limit',
  'locale',
  'query',
] satisfies (keyof SearchManyBody)[]);

async function readBody<T>(req: FrogBotRequest, keys: ReadonlySet<string>): Promise<T> {
  const body = await readJSONObject(req);

  for (const key of Object.keys(body)) {
    if (!keys.has(key)) {
      throw searchInvalid(`Search does not support the '${key}' option.`);
    }
  }

  return body as T;
}

export function buildSearchEndpoints({ collection }: { collection: string }): Endpoint[] {
  return [
    {
      method: 'post',
      path: '/search',
      handler: async (req) => {
        const body = await readBody<SearchBody>(req, searchBodyKeys);

        const result = await req.frogbot.search({
          ...body,
          collection,
          overrideAccess: false,
          req,
        });

        return Response.json(result);
      },
    },
  ];
}

export function buildSearchManyEndpoint(): Endpoint {
  return {
    method: 'post',
    path: '/frogbot/search',
    handler: async (req) => {
      const body = await readBody<SearchManyBody>(req, searchManyBodyKeys);

      const result = await req.frogbot.searchMany({ ...body, overrideAccess: false, req });

      return Response.json(result);
    },
  };
}
