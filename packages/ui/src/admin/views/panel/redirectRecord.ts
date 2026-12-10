import type { SanitizedCollectionConfig } from 'payload';

import { parseRecordParam } from './panelNavigation.js';

function panelOff(collectionConfig: SanitizedCollectionConfig): boolean {
  return (
    (collectionConfig.admin?.custom?.frogbot as { panel?: unknown } | undefined)?.panel === false
  );
}

/**
 * Sends `?record=` to the record's edit page when the panel can't show it: the view's collection
 * has `admin.panel: false`, or `?record=<slug>:<id>` names a record of a collection that has. Links
 * copied from a panel keep working after it's turned off. `redirect` gets the admin path to go to.
 */
export function redirectRecordParam({
  collectionConfig,
  collections,
  record,
  redirect,
}: {
  collectionConfig: SanitizedCollectionConfig;
  collections: SanitizedCollectionConfig[];
  record: unknown;
  redirect: (path: `/${string}`) => void;
}): void {
  const param = Array.isArray(record) ? record[0] : record;
  if (typeof param !== 'string') return;

  const linked = parseRecordParam(param, collectionConfig.slug, (slug) =>
    collections.some((collection) => collection.slug === slug),
  );

  if (!linked || linked.id === '.' || linked.id === '..') return;

  const target =
    linked.collection === collectionConfig.slug
      ? collectionConfig
      : collections.find((collection) => collection.slug === linked.collection);

  if (!target || (!panelOff(collectionConfig) && !panelOff(target))) return;

  redirect(`/collections/${target.slug}/${encodeURIComponent(linked.id)}`);
}
