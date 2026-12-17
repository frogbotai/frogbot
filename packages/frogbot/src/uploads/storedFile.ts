import path from 'node:path';

import type { UploadConfig } from 'payload';
import { getFileByPath } from 'payload';

import { frogbotError } from '../errors/catalog.js';
import { toPayloadRequest } from '../seams/request.js';
import type { FrogBotRequest } from '../types/request.js';
import { isMissingFileHandler } from './missingFile.js';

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
    const handlers = (collection.upload.handlers ?? []).filter(
      (handler) => !isMissingFileHandler(handler),
    );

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

  if (!signal) return new Uint8Array(await file.arrayBuffer());

  const cancel = () => void file.body?.cancel(signal.reason).catch(() => undefined);

  signal.addEventListener('abort', cancel, { once: true });

  try {
    return new Uint8Array(await abortable(file.arrayBuffer(), signal));
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

const READ_TIMEOUT_MS = 30_000;

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new Error('The file read was stopped.');
}

function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(abortReason(signal));

    if (signal.aborted) abort();

    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

function tooLarge(label: string, maxBytes: number): Error {
  return frogbotError('chat.file-too-large', `File '${label}' is larger than ${maxBytes} bytes.`);
}

/** The argument of `readStoredBytes`. */
export type ReadStoredBytesProps = {
  /** Gives the storage handlers the user and context. Nothing checks its access. */
  req: FrogBotRequest;
  /** The upload collection's slug. */
  collection: string;
  /** The upload record, or at least its `id`, `filename`, `prefix` and `filesize`. */
  doc: StoredDocument & { filesize?: unknown };
  /** The name errors use for the file, such as its filename. */
  label: string;
  /** Stops the read, for example when the person stops a chat turn. */
  signal?: AbortSignal | null;
  /** Fails with `chat.file-too-large` above this many bytes. */
  maxBytes?: number;
  /** @default 30000 */
  timeoutMs?: number;
};

/**
 * Reads a stored upload's bytes through the collection's storage handlers, else from its
 * `staticDir`, with a size cap, a timeout (30 seconds by default) and the caller's signal, so a
 * stopped turn stops the read. Errors name the file by `label`. It checks no access: fetch the doc
 * with `findByID` and the user's `req` first.
 *
 * @example
 * const media = await req.frogbot.findByID({ collection: 'media', id, req });
 * if (typeof media.filename === 'string') {
 *   const bytes = await readStoredBytes({
 *     req,
 *     collection: 'media',
 *     doc: { id: media.id, filename: media.filename, filesize: media.filesize },
 *     label: media.filename,
 *   });
 * }
 */
export async function readStoredBytes({
  req,
  collection,
  doc,
  label,
  signal,
  maxBytes,
  timeoutMs = READ_TIMEOUT_MS,
}: ReadStoredBytesProps): Promise<Buffer> {
  if (maxBytes !== undefined && typeof doc.filesize === 'number' && doc.filesize > maxBytes) {
    throw tooLarge(label, maxBytes);
  }

  const timeout = AbortSignal.timeout(timeoutMs);
  const bounded = signal ? AbortSignal.any([signal, timeout]) : timeout;

  if (bounded.aborted) throw abortReason(bounded);

  const read = storedFileReader({
    req,
    collection: await storedCollection({ req, slug: collection }),
    signal: bounded,
  });

  const data = await abortable(
    read({ id: doc.id, filename: doc.filename, ...(doc.prefix ? { prefix: doc.prefix } : {}) }),
    bounded,
  ).catch(() => {
    if (bounded.aborted) throw abortReason(bounded);

    throw frogbotError('chat.file-unavailable', `File '${label}' is unavailable.`);
  });

  if (maxBytes !== undefined && data.byteLength > maxBytes) throw tooLarge(label, maxBytes);

  return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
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
