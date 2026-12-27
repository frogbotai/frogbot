import { type Access, executeAccess, type FrogBotRequest, type Where } from 'frogbot';

const PAGE = 1000;

const visible = (): Where[] => [
  { removed: { not_equals: true } },
  { trashed: { not_equals: true } },
];

type Id = number | string;

type Mention = { id: Id; source: { value: Id } };

type Records = { mentionsSlug: string; req: FrogBotRequest; slug: string };

async function readableIds({ mentionsSlug, req, slug }: Records): Promise<Id[]> {
  const readable = { collection: slug, overrideAccess: false, req };

  const read = async (where?: Where) => {
    const { docs } = await req.frogbot.find({
      ...readable,
      depth: 0,
      joins: false,
      pagination: false,
      select: {},
      where,
    });

    return docs.map((doc) => doc.id);
  };

  const { flattenedFields, versions } = req.frogbot.collections[mentionsSlug].config;
  const source = flattenedFields.find(({ name }) => name === 'source');

  if (versions || source?.type !== 'relationship' || source.hasMany || source.localized) {
    return read();
  }

  const mentions = (limit: number) =>
    req.frogbot.db.find<Mention>({
      collection: mentionsSlug,
      limit,
      locale: req.locale ?? undefined,
      req,
      select: { source: true },
      where: { and: [{ 'source.relationTo': { equals: slug } }, ...visible()] },
    });

  const first = await mentions(PAGE);

  if (first.hasNextPage) {
    const { totalDocs } = await req.frogbot.count(readable);

    if (totalDocs <= first.totalDocs) return read();
  }

  const { docs } = first.hasNextPage ? await mentions(0) : first;
  const ids = [...new Set(docs.map(({ source }) => source.value))];
  const found: Id[] = [];

  for (let start = 0; start < ids.length; start += PAGE) {
    found.push(...(await read({ id: { in: ids.slice(start, start + PAGE) } })));
  }

  return found;
}

async function readableWhere({ mentionsSlug, req, slug }: Records): Promise<null | Where> {
  const collection = req.frogbot.collections[slug];

  if (!collection) return null;

  const result = await executeAccess(
    { disableErrors: true, req, slug },
    collection.config.access.read,
  );

  if (result === true) return { 'source.relationTo': { equals: slug } };
  if (!result) return null;

  const ids = await readableIds({ mentionsSlug, req, slug });

  if (!ids.length) return { id: { in: [] } };

  return { and: [{ 'source.relationTo': { equals: slug } }, { 'source.value': { in: ids } }] };
}

/**
 * Read: signed in, and only mentions in records the user may read, as comments are. Rows of a
 * removed chip or a trashed record never show. When a rule gives the user only some records, it
 * checks the records with mentions in them, or lists every record the user may read when those are
 * fewer. It always lists them when mentions have versions, because an older version can be in
 * another record than its mention, and when the app gives a mention several sources or one for each
 * locale. The lookup asks the database itself, so no app hook or field access changes its answer.
 */
export function readAccess(sources: readonly string[], mentionsSlug: string): Access {
  return async ({ req }) => {
    if (!req.user) return false;

    const wheres = await Promise.all(
      sources.map((slug) => readableWhere({ mentionsSlug, req, slug })),
    );

    const or = wheres.filter((where): where is Where => where !== null);

    return or.length ? { and: [{ or }, ...visible()] } : false;
  };
}
