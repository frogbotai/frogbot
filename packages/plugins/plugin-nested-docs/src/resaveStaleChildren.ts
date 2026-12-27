import { getParents } from '@payloadcms/plugin-nested-docs';
import type { Breadcrumb, NestedDocsPluginConfig } from '@payloadcms/plugin-nested-docs/types';
import type { CollectionAfterChangeHook } from 'payload';
import { isolateObjectProperty } from 'payload';

type Doc = Record<string, unknown>;

type Branch = { breadcrumbs: Partial<Breadcrumb>[]; docs: Doc[] };

type ResaveStaleChildrenProps = {
  options: NestedDocsPluginConfig;
  resaveChildren: CollectionAfterChangeHook;
};

type StaleCheckProps = Pick<Parameters<CollectionAfterChangeHook>[0], 'collection' | 'req'> &
  Pick<ResaveStaleChildrenProps, 'options'>;

const PARENTS_PER_QUERY = 100;

const toKey = (breadcrumbs: Partial<Breadcrumb>[]) =>
  JSON.stringify(breadcrumbs.map(({ doc, label, url }) => [doc, label, url]));

async function findChildren({
  collection,
  options,
  parents,
  req,
}: { parents: unknown[] } & StaleCheckProps) {
  const { payload } = req;
  const breadcrumbsField = options.breadcrumbsFieldSlug || 'breadcrumbs';

  const find = async (draft: boolean) => {
    const query = {
      collection: collection.slug,
      depth: 0,
      draft,
      limit: 0,
      overrideAccess: true,
      where: { [options.parentFieldSlug || 'parent']: { in: parents } },
    };

    const { docs } = await payload.find({ ...query, req });

    if (docs.length === 0 || !payload.config.localization) {
      return docs.map((doc) => ({ doc, stored: doc[breadcrumbsField] }));
    }

    const own = await payload.find({
      ...query,
      fallbackLocale: false,
      req: isolateObjectProperty(req, 'fallbackLocale'),
      select: { [breadcrumbsField]: true },
    });

    const stored = new Map(own.docs.map((doc) => [doc.id, doc[breadcrumbsField]]));

    return docs.map((doc) => ({ doc, stored: stored.get(doc.id) }));
  };

  const saved = await find(false);

  if (!collection.versions?.drafts) return saved;

  const drafts = (await find(true)).filter(({ doc }) => doc._status === 'draft');
  const newer = new Set(drafts.map(({ doc }) => doc.id));

  return [...drafts, ...saved.filter(({ doc }) => doc._status !== 'draft' || !newer.has(doc.id))];
}

async function hasStaleDescendant({
  id,
  collection,
  options,
  req,
}: { id: unknown } & StaleCheckProps) {
  const parentField = options.parentFieldSlug || 'parent';

  const extend = (branch: Branch | undefined, doc: Doc): Branch => {
    const docs = [...(branch?.docs ?? []), doc];
    const url = options.generateURL?.(docs, doc, collection, req);
    const title = doc[collection.admin?.useAsTitle ?? ''];

    const label = options.generateLabel
      ? options.generateLabel(docs, doc, collection, req)
      : typeof title === 'string' || typeof title === 'number'
        ? String(title)
        : '';

    return {
      breadcrumbs: [...(branch?.breadcrumbs ?? []), { doc: doc.id as string, label, url }],
      docs,
    };
  };

  const pending: [unknown, Branch | undefined][] = [[id, undefined]];

  while (pending.length > 0) {
    const parents = new Map(pending.splice(-PARENTS_PER_QUERY));
    const children = await findChildren({ collection, options, parents: [...parents.keys()], req });

    if (children.length > 0 && parents.has(id)) {
      const docs = await getParents(req, options, collection, { [parentField]: id });

      parents.set(id, docs.reduce<Branch | undefined>(extend, undefined));
    }

    for (const { doc, stored } of children) {
      const branch = extend(parents.get(doc[parentField]), doc);

      if (!Array.isArray(stored) || toKey(stored) !== toKey(branch.breadcrumbs)) return true;

      if (doc._status !== 'draft') pending.push([doc.id, branch]);
    }
  }

  return false;
}

/**
 * Runs `resaveChildren` only when it would change the breadcrumbs of a page below the saved one,
 * or when that can't be checked.
 */
export function resaveStaleChildren({
  options,
  resaveChildren,
}: ResaveStaleChildrenProps): CollectionAfterChangeHook {
  return async (args) => {
    const { collection, doc, req } = args;

    if (collection.versions?.drafts && doc._status !== 'published') return;

    const stale = await hasStaleDescendant({ id: doc.id, collection, options, req }).catch(
      () => true,
    );

    if (stale) return resaveChildren(args);
  };
}
