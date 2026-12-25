import type { CollectionModel } from '../collection.js';
import { getErrorCode } from './createSearchSetupError.js';

const unsupportedCodes = new Set([224, 40324]);

const rankFusionSupport = new WeakMap<object, Promise<boolean>>();

export function supportsRankFusion(Model: CollectionModel): Promise<boolean> {
  const connection = Model.db;
  const cached = rankFusionSupport.get(connection);

  if (cached) return cached;

  const pipeline = [
    { $rankFusion: { input: { pipelines: { probe: [{ $sort: { _id: 1 } }, { $limit: 1 }] } } } },
    { $limit: 1 },
  ];

  const supported = Model.collection
    .aggregate(pipeline)
    .toArray()
    .then(
      () => true,
      (error: unknown) => {
        const code = getErrorCode(error);

        if (typeof code === 'number' && unsupportedCodes.has(code)) return false;

        rankFusionSupport.delete(connection);

        throw error;
      },
    );

  rankFusionSupport.set(connection, supported);

  return supported;
}
