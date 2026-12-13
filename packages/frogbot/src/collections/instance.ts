import type { Payload } from 'payload';

import type { FrogBot } from '../frogbot.js';
import type { Collection } from './config/types.js';

type FrogBotCustom = {
  auth?: boolean;
};

/** The `frogbot.collections` entry for one Payload collection. */
export function toCollection(
  frogbot: FrogBot,
  c: Payload['config']['collections'][number],
): Collection {
  const fb = (c.custom as { frogbot?: FrogBotCustom } | undefined)?.frogbot ?? {};
  const search = frogbot.config.collections.find(({ slug }) => slug === c.slug)?.search;

  return {
    slug: c.slug,
    auth: fb.auth ?? false,
    useAsTitle: c.admin.useAsTitle ?? 'id',
    ...(search ? { search } : {}),
  };
}
