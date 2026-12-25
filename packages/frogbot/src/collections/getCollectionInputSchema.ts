import {
  type EntityInputSchema,
  getCollectionInputSchema as payloadGetCollectionInputSchema,
} from 'payload';

import { toPayloadRequest } from '../seams/request.js';
import type { FrogBotRequest } from '../types/request.js';

export type { EntityInputSchema };

/** The argument of `getCollectionInputSchema`. */
export type GetCollectionInputSchemaProps = {
  collectionSlug: string;
  req: FrogBotRequest;
  /** Keep optional fields marked deprecated, which are hidden by default. Pass `true` when validating input. */
  shouldKeepDeprecatedProperties?: boolean;
};

/**
 * The JSON schema of the data a create or update of the collection accepts, for example to hand
 * a model the shape of a page. `null` when no collection has that slug.
 */
export function getCollectionInputSchema({
  req,
  ...args
}: GetCollectionInputSchemaProps): EntityInputSchema | null {
  return payloadGetCollectionInputSchema({ ...args, req: toPayloadRequest(req) });
}
