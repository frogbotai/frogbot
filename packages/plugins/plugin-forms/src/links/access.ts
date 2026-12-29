import {
  type Access,
  type AccessResult,
  type FrogBotRequest,
  toStoredID,
  type Where,
} from 'frogbot';

export const FORM_LINKS_SLUG = 'form-links';

const PAGE = 1000;

const CREATE_KEY = 'plugin-forms:create-link';
const creating = new WeakSet<object>();

/** Runs `fn` with the request allowed to make `form-links` rows: only `createFormLink` does. */
export async function asLinkCreate<T>(req: FrogBotRequest, fn: () => Promise<T>): Promise<T> {
  const flag = Object.freeze({});
  creating.add(flag);
  req.context[CREATE_KEY] = flag;

  try {
    return await fn();
  } finally {
    delete req.context[CREATE_KEY];
  }
}

export function isLinkCreate(req: Pick<FrogBotRequest, 'context'>): boolean {
  const value: unknown = req.context?.[CREATE_KEY];

  return typeof value === 'object' && value !== null && creating.has(value);
}

/** The records of one collection whose links a user may manage: all of them, or these IDs. */
export type RecordGrant = { collection: string; ids?: string[] };

/** The collection's `access.update` as Payload runs it, with its default when there is none. */
export function updateRule(req: FrogBotRequest, slug: string) {
  return req.frogbot.collections[slug]?.config.access.update;
}

async function matchingIds(
  req: FrogBotRequest,
  slug: string,
  where: Where,
  limit?: number,
): Promise<string[]> {
  const result = await req.frogbot.find({
    collection: slug,
    where,
    limit,
    pagination: false,
    select: {},
    depth: 0,
    overrideAccess: true,
    req,
  });

  return result.docs.map(({ id }) => String(id));
}

/** True when the request's user passes `slug`'s update rule for the record `id`. */
export async function canUpdateRecord(
  req: FrogBotRequest,
  slug: string,
  id: number | string,
): Promise<boolean> {
  const rule = updateRule(req, slug);
  const result: AccessResult = rule ? await rule({ req, id, slug }) : Boolean(req.user);

  if (result === true) return true;
  if (!result) return false;

  const ids = await matchingIds(req, slug, { and: [{ id: { equals: id } }, result] });

  return ids.length > 0;
}

async function linkedIds(req: FrogBotRequest, slug: string, where: Where): Promise<string[]> {
  const { flattenedFields, versions } = req.frogbot.collections[FORM_LINKS_SLUG].config;
  const recordId = flattenedFields.find(({ name }) => name === 'recordId');

  if (versions || recordId?.type !== 'text' || recordId.hasMany || recordId.localized) {
    return matchingIds(req, slug, where);
  }

  const linked = (limit?: number) =>
    req.frogbot.db.findDistinct({
      collection: FORM_LINKS_SLUG,
      field: 'recordId',
      limit,
      locale: req.locale ?? undefined,
      req,
      where: { collection: { equals: slug } },
    });

  const first = await linked(PAGE);

  if (first.hasNextPage) {
    const { totalDocs } = await req.frogbot.count({
      collection: slug,
      overrideAccess: true,
      req,
      where,
    });

    if (totalDocs <= first.totalDocs) return matchingIds(req, slug, where);
  }

  const { values } = first.hasNextPage ? await linked() : first;

  const ids = values
    .map(({ recordId }) => toStoredID({ collection: slug, id: String(recordId), req }))
    .filter((id) => id !== null);

  const found: string[] = [];

  for (let start = 0; start < ids.length; start += PAGE) {
    const page: Where = { id: { in: ids.slice(start, start + PAGE) } };

    found.push(...(await matchingIds(req, slug, { and: [page, where] })));
  }

  return found.length ? found : matchingIds(req, slug, where, 1);
}

/**
 * The records of each collection whose update rule the request's user passes. When a rule gives the
 * user only some records, it checks the records with links, or lists every record the user may
 * update when those are fewer. It always lists them when links have versions, because an older
 * version can be for another record than its link, and when the app changes `recordId` to hold a
 * list or a value for each locale. The lookup asks the database itself, so no app hook or field
 * access changes its answer. When none of the user's records has a link, the grant names one without:
 * they may manage links, and there are none yet.
 */
export async function recordGrants(req: FrogBotRequest, slugs: string[]): Promise<RecordGrant[]> {
  const grants: RecordGrant[] = [];

  for (const slug of slugs) {
    const rule = updateRule(req, slug);
    const result: AccessResult = rule ? await rule({ req, slug }) : Boolean(req.user);

    if (result === true) grants.push({ collection: slug });
    else if (result) grants.push({ collection: slug, ids: await linkedIds(req, slug, result) });
  }

  return grants;
}

/** The `form-links` rows those grants cover, or `false` for none. */
export function linksWhere(grants: RecordGrant[]): Where | false {
  const clauses = grants.flatMap(({ collection, ids }): Where[] => {
    if (!ids) return [{ collection: { equals: collection } }];
    if (!ids.length) return [];

    return [{ and: [{ collection: { equals: collection } }, { recordId: { in: ids } }] }];
  });

  if (!clauses.length) return false;

  return clauses.length === 1 ? clauses[0] : { or: clauses };
}

/** Default `form-links` access: people who can update a record manage its links. */
export function linksAccess(slugs: string[]): Access {
  return async ({ req }) => linksWhere(await recordGrants(req, slugs));
}
