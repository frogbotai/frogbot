import path from 'node:path';

import type { UploadConfig } from 'payload';
import { getFileByPath } from 'payload';

import { frogbotError } from '../errors/catalog.js';
import { toPayloadRequest } from '../seams/request.js';
import type { FrogBotRequest } from '../types/request.js';

export type StoredCollection = {
  slug: string;
  upload: UploadConfig;
};

export type StoredDocument = {
  id: string | number;
  filename: string;
  prefix?: string;
};

export type StoredFileReader = (doc: StoredDocument) => Promise<Uint8Array>;

export async function storedCollection({
  req,
  slug,
}: {
  req: FrogBotRequest;
  slug: string;
}): Promise<StoredCollection> {
  const config = await req.frogbot.config._internal.payloadConfig;
  const collection = config.collections.find((entry) => entry.slug === slug);

  return {
    slug,
    upload: collection && typeof collection.upload === 'object' ? collection.upload : {},
  };
}

/** Reads a stored upload's bytes through the collection's storage handlers, else from disk. Each document is read once. */
export function storedFileReader({
  req,
  collection,
  signal,
}: {
  req: FrogBotRequest;
  collection: StoredCollection;
  signal?: AbortSignal;
}): StoredFileReader {
  const reads = new Map<string | number, Promise<Uint8Array>>();
  let handlerReq: Promise<FrogBotRequest> | undefined;

  const readFile: StoredFileReader = async (doc) => {
    const handlers = collection.upload.handlers ?? [];

    if (handlers.length > 0) {
      handlerReq ??= req.frogbot.createRequest({ user: req.user, context: req.context });

      const response = await handlerResponse({ handlers, req: await handlerReq, doc, collection });

      if (response) return responseBytes({ response, filename: doc.filename, signal });
    }

    return localFile({ upload: collection.upload, slug: collection.slug, filename: doc.filename });
  };

  return (doc) => {
    if (!reads.has(doc.id)) reads.set(doc.id, readFile(doc));

    return reads.get(doc.id)!;
  };
}

async function handlerResponse({
  handlers,
  req,
  doc,
  collection,
}: {
  handlers: NonNullable<UploadConfig['handlers']>;
  req: FrogBotRequest;
  doc: StoredDocument;
  collection: StoredCollection;
}): Promise<Response | undefined> {
  const headers = new Headers();

  const params = {
    collection: collection.slug,
    filename: doc.filename,
    ...(typeof doc.prefix === 'string' ? { prefix: doc.prefix } : {}),
  };

  for (const handler of handlers) {
    const response = await handler(toPayloadRequest(req), { doc, headers, params });

    if (response instanceof Response) return response;
  }

  return undefined;
}

async function responseBytes({
  response,
  filename,
  signal,
}: {
  response: Response;
  filename: string;
  signal?: AbortSignal;
}): Promise<Uint8Array> {
  const location = response.headers.get('location');
  const redirected = response.status >= 300 && response.status < 400 && location;
  const file = redirected ? await fetch(location, ...(signal ? [{ signal }] : [])) : response;

  if (!file.ok) throw frogbotError('chat.file-unavailable', `File '${filename}' is unavailable.`);

  return new Uint8Array(await file.arrayBuffer());
}

async function localFile({
  upload,
  slug,
  filename,
}: {
  upload: UploadConfig;
  slug: string;
  filename: string;
}): Promise<Uint8Array> {
  const staticDir = path.resolve(upload.staticDir || slug);
  const filePath = path.resolve(staticDir, filename);

  if (filePath.startsWith(`${staticDir}${path.sep}`)) {
    const file = await getFileByPath(filePath).catch(() => undefined);

    if (file?.data) return file.data;
  }

  throw frogbotError('chat.file-unavailable', `File '${filename}' is unavailable.`);
}
