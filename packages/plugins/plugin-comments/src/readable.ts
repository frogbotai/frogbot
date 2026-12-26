import { executeAccess, type FrogBotRequest, toStoredID, type Where } from 'frogbot';

const PAGE = 1000;

const FEW = 50;

type Records = { commentsSlug: string; req: FrogBotRequest; slug: string; where: Where };

async function readableIds({ commentsSlug, req, slug, where }: Records): Promise<string[]> {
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

    return docs.map((doc) => String(doc.id));
  };

  const { flattenedFields, versions } = req.frogbot.collections[commentsSlug].config;
  const documentId = flattenedFields.find(({ name }) => name === 'documentId');

  if (versions || documentId?.access?.read) return read();

  const commented = (limit?: number) =>
    req.frogbot.findDistinct({
      collection: commentsSlug,
      field: 'documentId',
      limit,
      overrideAccess: true,
      req,
      showHiddenFields: true,
      trash: true,
      where,
    });

  const first = await commented(FEW);
  const { totalDocs } = first;

  if (!totalDocs) return [];

  if (totalDocs > PAGE) {
    const { totalDocs: records } = await req.frogbot.count(readable);

    if (records <= totalDocs) return read();
  }

  const { values } = first.hasNextPage ? await commented() : first;

  const ids = values
    .map(({ documentId }) => toStoredID({ collection: slug, id: String(documentId), req }))
    .filter((id) => id !== null);

  const found: string[] = [];

  for (let start = 0; start < ids.length; start += PAGE) {
    found.push(...(await read({ id: { in: ids.slice(start, start + PAGE) } })));
  }

  return found;
}

/**
 * The comments on `slug`'s records that the request's user may read, or `null` for none. When
 * the user may read only some records, it takes the records that comments matching `where` are on
 * and asks which of those the user may read. If those are many, and more than the records the user
 * may read, it lists the records the user may read instead. It always does when comments have
 * versions, because a draft or an older version can be on another record than its comment, and when
 * the app limits who may read `documentId`, because listing its values fails for everyone else.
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

  const ids = await readableIds({ commentsSlug, req, slug, where: { and: [own, where] } });

  return { and: [own, { documentId: { in: ids } }] };
}
