import type { Access, FrogBotRequest, Where } from 'frogbot';
import { toPayloadRequest } from 'frogbot/internal';

async function readableWhere(req: FrogBotRequest, slug: string): Promise<null | Where> {
  const payloadReq = toPayloadRequest(req);
  const collection = payloadReq.payload.collections[slug];

  if (!collection) return null;

  const read = collection.config.access.read;
  const result = read
    ? await read({ req: payloadReq, slug } as Parameters<typeof read>[0])
    : Boolean(req.user);

  if (result === true) return { 'source.relationTo': { equals: slug } };
  if (!result) return null;

  const { docs } = await req.frogbot.find({
    collection: slug,
    depth: 0,
    overrideAccess: false,
    pagination: false,
    req,
    select: {},
  });

  return {
    and: [
      { 'source.relationTo': { equals: slug } },
      { 'source.value': { in: docs.map((doc) => doc.id) } },
    ],
  };
}

/**
 * Read: signed in, and only mentions in records the user may read, as comments are. Rows of a
 * removed chip or a trashed record never show.
 */
export function readAccess(sources: readonly string[]): Access {
  return async ({ req }) => {
    if (!req.user) return false;

    const wheres = await Promise.all(sources.map((slug) => readableWhere(req, slug)));
    const or = wheres.filter((where): where is Where => where !== null);

    if (!or.length) return false;

    const visible: Where[] = [
      { or },
      { removed: { not_equals: true } },
      { trashed: { not_equals: true } },
    ];

    return { and: visible };
  };
}
