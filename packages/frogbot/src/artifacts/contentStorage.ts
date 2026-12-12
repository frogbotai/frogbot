import type { Config as PayloadConfig } from 'payload';

import { CHAT_ARTIFACTS_SLUG } from './collection.js';

type DatabaseAdapterResult = PayloadConfig['db'];

type Stored = { value: unknown };

type Doc = Record<string, unknown>;

function isStored(content: unknown): content is Stored {
  return (
    typeof content === 'object' &&
    content !== null &&
    !Array.isArray(content) &&
    Object.keys(content).length === 1 &&
    'value' in content
  );
}

/** Wraps artifact content for its JSON column, so a string stays a string on every database. */
export function encodeArtifactContent(content: unknown): unknown {
  return content === undefined ? undefined : { value: content };
}

/** The artifact content a JSON column holds, unwrapped. */
export function decodeArtifactContent(stored: unknown): unknown {
  return isStored(stored) ? stored.value : stored;
}

function encodeData<T>(data: T): T {
  if (typeof data !== 'object' || data === null || !('content' in data)) return data;

  return { ...data, content: encodeArtifactContent(data.content) };
}

function decodeDoc<T>(doc: T): T {
  if (typeof doc !== 'object' || doc === null || !('content' in doc)) return doc;

  return { ...doc, content: decodeArtifactContent(doc.content) };
}

function decodeVersion<T>(doc: T): T {
  if (typeof doc !== 'object' || doc === null || !('version' in doc)) return doc;

  return { ...doc, version: decodeDoc(doc.version) };
}

function decodeDocs<T>(result: T, decode: (doc: unknown) => unknown): T {
  if (typeof result !== 'object' || result === null || !('docs' in result)) return result;

  return Array.isArray(result.docs) ? { ...result, docs: result.docs.map(decode) } : result;
}

/**
 * Stores artifact content wrapped as `{ value }` in its JSON column, and unwraps it on every read.
 * Postgres hands a `jsonb` string back already parsed, and Drizzle parses it again, so a document
 * whose whole text is valid JSON, such as `2026`, would come back as a number. Wrapping happens at
 * the adapter, below Payload's hooks and the revision claim, so every path reads and writes text.
 */
export function withArtifactContentStorage(adapter: DatabaseAdapterResult): DatabaseAdapterResult {
  return {
    ...adapter,
    init(args) {
      const database = adapter.init(args);
      const ours = (collection: unknown) => collection === CHAT_ARTIFACTS_SLUG;
      const {
        create,
        createVersion,
        deleteOne,
        find,
        findOne,
        findVersions,
        queryDrafts,
        updateMany,
        updateOne,
        updateVersion,
        upsert,
      } = database;

      database.create = async function (this: typeof database, args) {
        if (!ours(args.collection)) return create.call(this, args);

        return decodeDoc(await create.call(this, { ...args, data: encodeData(args.data) }));
      };

      database.updateOne = async function (this: typeof database, args) {
        if (!ours(args.collection)) return updateOne.call(this, args);

        return decodeDoc(await updateOne.call(this, { ...args, data: encodeData(args.data) }));
      };

      database.updateMany = async function (this: typeof database, args) {
        if (!ours(args.collection)) return updateMany.call(this, args);

        const docs = await updateMany.call(this, { ...args, data: encodeData(args.data) });

        return docs ? docs.map((doc: Doc) => decodeDoc(doc)) : docs;
      };

      database.upsert = async function (this: typeof database, args) {
        if (!ours(args.collection)) return upsert.call(this, args);

        return decodeDoc(await upsert.call(this, { ...args, data: encodeData(args.data) }));
      };

      database.deleteOne = async function (this: typeof database, args) {
        const doc = await deleteOne.call(this, args);

        return ours(args.collection) ? decodeDoc(doc) : doc;
      };

      database.findOne = async function (this: typeof database, args) {
        const doc = await findOne.call(this, args);

        return ours(args.collection) ? decodeDoc(doc) : doc;
      } as typeof findOne;

      database.find = async function (this: typeof database, args) {
        const result = await find.call(this, args);

        return ours(args.collection) ? decodeDocs(result, decodeDoc) : result;
      } as typeof find;

      database.queryDrafts = async function (this: typeof database, args) {
        const result = await queryDrafts.call(this, args);

        return ours(args.collection) ? decodeDocs(result, decodeDoc) : result;
      } as typeof queryDrafts;

      database.findVersions = async function (this: typeof database, args) {
        const result = await findVersions.call(this, args);

        return ours(args.collection) ? decodeDocs(result, decodeVersion) : result;
      } as typeof findVersions;

      database.createVersion = async function (this: typeof database, args) {
        if (!ours(args.collectionSlug)) return createVersion.call(this, args);

        const versionData = encodeData(args.versionData);

        return decodeVersion(await createVersion.call(this, { ...args, versionData }));
      } as typeof createVersion;

      database.updateVersion = async function (this: typeof database, args) {
        if (!ours(args.collection)) return updateVersion.call(this, args);

        const versionData = { ...args.versionData, version: encodeData(args.versionData.version) };

        return decodeVersion(await updateVersion.call(this, { ...args, versionData }));
      } as typeof updateVersion;

      return database;
    },
  };
}
