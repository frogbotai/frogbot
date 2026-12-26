import {
  type Access,
  type CollectionAfterOperationHook,
  type CollectionBeforeOperationHook,
  type CollectionBeforeReadHook,
  type FrogBotRequest,
  isolateObjectProperty,
  type Where,
} from 'frogbot';

import { readableWhere } from './readable.js';

type Targets = readonly string[];

const READ = Symbol('plugin-comments:read');

type Read = { filter?: Promise<false | Where>; user: unknown; where?: Where };

type ReadRequest = FrogBotRequest & { [READ]?: Read };

function namesStoredFields(fields: { name: string }[], where: Where): boolean {
  return Object.entries(where).every(([path, value]) => {
    if (Array.isArray(value)) return value.every((item: Where) => namesStoredFields(fields, item));
    if (path === 'id') return true;

    const field = fields.find(({ name }) => name === path);

    return Boolean(
      field && !('hasMany' in field && field.hasMany) && !('virtual' in field && field.virtual),
    );
  });
}

/**
 * Notes what a read asks for, so `readAccess` checks only the records those comments are on. Each
 * read gets its own view of the request, because several can run on one request at once. It notes
 * no `where` for a read that joins other comments, or that names more than the comment's own stored
 * fields, because the read checks those paths only after its access.
 */
export const startRead: CollectionBeforeOperationHook = ({
  args,
  collection,
  operation,
  overrideAccess,
  req,
}) => {
  if (overrideAccess || (operation !== 'read' && operation !== 'count')) return;

  const { flattenedFields, joins, polymorphicJoins, versions } = collection;
  const where = 'where' in args ? args.where : undefined;
  const joined = Object.keys(joins).length > 0 || polymorphicJoins.length > 0;
  const narrows = where && !joined && !versions && namesStoredFields(flattenedFields, where);
  const view: ReadRequest = isolateObjectProperty<ReadRequest>(req, READ);

  view[READ] = { user: req.user, where: narrows ? where : undefined };

  return { ...args, req: view };
};

/** Drops what `startRead` noted once the comments are found, so later hooks can read any others. */
export const endRead: CollectionBeforeReadHook = ({ doc, req }) => {
  delete (req as ReadRequest)[READ];

  return doc;
};

/** Does the same as `endRead` for a count, and for a read that finds no comments. */
export const endOperation: CollectionAfterOperationHook = ({ req, result }) => {
  delete (req as ReadRequest)[READ];

  return result;
};

/**
 * Read: signed in, and only comments on records the user may read. Checking those records runs on
 * a request without the note, so a comments read inside it works out its own answer.
 */
export function readAccess(targets: Targets, commentsSlug: string): Access {
  const filter = async (request: FrogBotRequest, where?: Where): Promise<false | Where> => {
    const req: ReadRequest = isolateObjectProperty<ReadRequest>(request, READ);

    delete req[READ];

    const wheres = await Promise.all(
      targets.map((slug) => readableWhere({ commentsSlug, req, slug, where })),
    );

    const or = wheres.filter((where): where is Where => where !== null);

    return or.length ? { or } : false;
  };

  return ({ id, req }) => {
    if (!req.user) return false;
    if (id !== undefined) return filter(req, { id: { equals: id } });

    const read = (req as ReadRequest)[READ];

    if (read?.user !== req.user) return filter(req);

    return (read.filter ??= filter(req, read.where));
  };
}

/** Create: signed in as an author, on a collection with comments, on a record the user may read. */
export function createAccess(targets: Targets, userSlug: string): Access {
  return async ({ data, req }) => {
    if (req.user?.collection !== userSlug) return false;
    if (!data) return true;

    const { collection, documentId } = data as { collection?: unknown; documentId?: unknown };

    if (typeof collection !== 'string' || !targets.includes(collection)) return false;
    if (typeof documentId !== 'string' && typeof documentId !== 'number') return false;

    const record = await req.frogbot
      .findByID({
        collection,
        depth: 0,
        disableErrors: true,
        id: documentId,
        overrideAccess: false,
        req,
      })
      .catch(() => null);

    return Boolean(record);
  };
}

/** Update and delete: the comment's author only. */
export function authorAccess(userSlug: string): Access {
  return ({ req }) =>
    req.user?.collection === userSlug ? { author: { equals: req.user.id } } : false;
}
