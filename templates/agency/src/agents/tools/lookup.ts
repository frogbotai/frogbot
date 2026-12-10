import type { CollectionSlug, ToolCtx, Where } from 'frogbot';

const idPattern = /^(\d+|[a-f\d]{24})$/i;

/** Runs a Local API find as the person in the chat, or trusted on a code-started run. */
export async function findAll<T extends CollectionSlug>(
  ctx: ToolCtx,
  collection: T,
  where: Where,
  options: { sort?: string; limit?: number } = {},
) {
  const { docs } = await ctx.req.frogbot.find({
    collection,
    where,
    depth: 0,
    sort: options.sort,
    limit: options.limit ?? 0,
    pagination: options.limit !== undefined,
    req: ctx.req,
    overrideAccess: ctx.overrideAccess,
  });

  return docs;
}

/** A record the person named, or a message for the model that says why it can't pick one. */
export type Found<T extends CollectionSlug> =
  { doc: Awaited<ReturnType<typeof findAll<T>>>[number] } | { error: string };

/**
 * Finds one record by its id, a value of one of `fields` in any case, or a title that contains
 * `ref`. Several partial matches return an error that lists them, so the model asks which one.
 */
export async function findOne<T extends CollectionSlug>(
  ctx: ToolCtx,
  collection: T,
  ref: string,
  fields: [title: string, ...exact: string[]],
  scope?: Where,
): Promise<Found<T>> {
  const text = ref
    .trim()
    .replace(/^the\s+/i, '')
    .replace(/\s+(project|client|task)$/i, '');

  if (!text) {
    return { error: `Say which ${collection} record you mean.` };
  }

  const [title] = fields;
  const within = (where: Where): Where =>
    scope ? { and: [scope, where] } : where;

  const lower = text.toLowerCase();
  const exact = (
    await findAll(
      ctx,
      collection,
      within({
        or: [
          ...(idPattern.test(text) ? [{ id: { equals: text } }] : []),
          ...fields.map((field) => ({ [field]: { like: text } })),
        ],
      }),
      { limit: 50 },
    )
  ).filter(
    (doc) =>
      String(doc.id) === text ||
      fields.some(
        (field) =>
          String(Reflect.get(doc, field) ?? '').toLowerCase() === lower,
      ),
  );

  if (exact.length === 1) return { doc: exact[0] };

  const partial = await findAll(
    ctx,
    collection,
    within({ [title]: { like: text } }),
    {
      limit: 6,
    },
  );

  if (partial.length === 1) return { doc: partial[0] };

  if (partial.length === 0) {
    return {
      error: `No ${collection} record matches "${text}" that you can see.`,
    };
  }

  const names = partial
    .slice(0, 5)
    .map((doc) => `"${String(Reflect.get(doc, title))}"`);

  return {
    error: `"${text}" matches several ${collection}: ${names.join(', ')}. Ask which one.`,
  };
}

/** Finds a teammate by name or email; "me" is the signed-in person. */
export async function findPerson(
  ctx: ToolCtx,
  ref: string,
): Promise<Found<'users'>> {
  if (['me', 'myself', 'i'].includes(ref.trim().toLowerCase())) {
    const { user } = ctx.req;

    return user
      ? { doc: user }
      : { error: 'Nobody is signed in, so "me" means no one.' };
  }

  return findOne(ctx, 'users', ref, ['name', 'email']);
}

/** The id of a relationship value, whether or not it was populated. */
export function idOf<T extends number | string>(
  value: T | { id: T } | null | undefined,
) {
  return value && typeof value === 'object' ? value.id : (value ?? undefined);
}

/** Sums the `duration` seconds of time entries. */
export function totalSeconds(entries: { duration?: number | null }[]): number {
  return entries.reduce((sum, entry) => sum + (entry.duration ?? 0), 0);
}
