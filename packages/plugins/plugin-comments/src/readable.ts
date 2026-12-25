import { executeAccess, type FrogBotRequest, type Where } from 'frogbot';

const PAGE = 1000;

const OBJECT_ID = /^[\da-f]{24}$/i;

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

type Records = { ids: string[]; req: FrogBotRequest; slug: string };

type Commented = { collection: string; locale?: string; where: Where };

function storedIds({ ids, req, slug }: Records): (number | string)[] {
  const { collections, db } = req.frogbot;
  const custom = collections[slug]?.config.flattenedFields.find(({ name }) => name === 'id');
  const generated = custom ? undefined : db.name;

  if ((custom?.type ?? db.defaultIDType) === 'number') {
    const limit = generated === 'postgres' ? 2 ** 31 : Infinity;

    return ids
      .map(Number)
      .filter(
        (id, index) =>
          String(id) === ids[index] &&
          Math.abs(id) < limit &&
          (custom !== undefined || Number.isInteger(id)),
      );
  }

  if (generated === 'mongoose') return ids.filter((id) => OBJECT_ID.test(id));
  if (generated === 'postgres') return ids.filter((id) => UUID.test(id));

  return ids;
}

async function readableIds({
  commented,
  req,
  slug,
}: Omit<Records, 'ids'> & { commented: Commented }): Promise<string[]> {
  const { db } = req.frogbot;
  const readable = { collection: slug, overrideAccess: false, req };

  const read = async (where?: Where) => {
    const { docs } = await req.frogbot.find({
      ...readable,
      depth: 0,
      pagination: false,
      select: {},
      where,
    });

    return docs.map((doc) => String(doc.id));
  };

  const { totalDocs: comments } = await db.count({ ...commented, req });

  if (comments > PAGE) {
    const { totalDocs: records } = await req.frogbot.count(readable);

    if (records <= comments) return read();
  }

  const { values } = await db.findDistinct({ ...commented, field: 'documentId', req });
  const ids = values.map(({ documentId }) => String(documentId));
  const stored = storedIds({ ids, req, slug });
  const found: string[] = [];

  for (let start = 0; start < stored.length; start += PAGE) {
    found.push(...(await read({ id: { in: stored.slice(start, start + PAGE) } })));
  }

  return found;
}

/**
 * The comments on `slug`'s records that the request's user may read, or `null` for none. When
 * the user may read only some records, it takes the records that comments matching `where` are on
 * and asks which of those the user may read. If more comments match than there are records the
 * user may read, it lists those records instead. It skips a stored id that the collection's id
 * type can't hold, because Postgres and MongoDB fail the whole query on one.
 */
export async function readableWhere({
  commentsSlug,
  req,
  slug,
  where = {},
}: {
  commentsSlug: string;
  req: FrogBotRequest;
  slug: string;
  where?: Where;
}): Promise<null | Where> {
  const collection = req.frogbot.collections[slug];

  if (!collection) return null;

  const result = await executeAccess(
    { disableErrors: true, req, slug },
    collection.config.access.read,
  );

  const own: Where = { collection: { equals: slug } };

  if (result === true) return own;
  if (!result) return null;

  const commented = {
    collection: commentsSlug,
    locale: req.locale ?? undefined,
    where: { and: [own, where] },
  };

  const ids = await readableIds({ commented, req, slug });

  return { and: [own, { documentId: { in: ids } }] };
}
