import type { Endpoint } from '../endpoints/types.js';
import { readJSONObject } from '../utilities/request.js';
import { aggregateInvalid } from './errors.js';
import type { AggregateOptions } from './types.js';

type AggregateBody = Omit<AggregateOptions, 'collection' | 'context' | 'overrideAccess' | 'req'>;

const aggregateBodyKeys = new Set<string>([
  'depth',
  'disableErrors',
  'draft',
  'fallbackLocale',
  'groupBy',
  'limit',
  'locale',
  'page',
  'populate',
  'sort',
  'trash',
  'values',
  'where',
] satisfies (keyof AggregateBody)[]);

/** `POST /api/<collection>/aggregate`, always as the signed-in user. */
export function buildAggregateEndpoints({ collection }: { collection: string }): Endpoint[] {
  return [
    {
      method: 'post',
      path: '/aggregate',
      handler: async (req) => {
        const body = await readJSONObject(req);

        for (const key of Object.keys(body)) {
          if (!aggregateBodyKeys.has(key)) {
            throw aggregateInvalid(`Aggregate does not support the '${key}' option.`);
          }
        }

        const result = await req.frogbot.aggregate({
          ...(body as AggregateBody),
          collection,
          overrideAccess: false,
          req,
        });

        return Response.json(result);
      },
    },
  ];
}
