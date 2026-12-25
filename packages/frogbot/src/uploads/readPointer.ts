import { frogbotError } from '../errors/catalog.js';
import type { TypeWithID } from '../types/generated.js';
import type { FrogBotRequest } from '../types/request.js';
import { type FilePointer, formatPointer, parsePointer } from './pointer.js';
import { readStoredBytes } from './storedFile.js';

export type ReadPointerProps = {
  req: FrogBotRequest;
  pointer: string | FilePointer;
  /** Refuse a file over this many bytes, before reading it when its size is known. */
  maxBytes?: number;
  /** Give up on the stored read after this long. Defaults to 30 seconds. */
  timeoutMs?: number;
};

/** A file read through its pointer: its document, name, type and bytes. */
export type PointerFile = {
  pointer: FilePointer;
  collection: string;
  doc: TypeWithID & Record<string, unknown>;
  filename: string;
  mimeType: string;
  data: Buffer;
};

/** The collection a pointer's role names: the chat assets collection or the `file: true` one. */
export function pointerCollection(req: FrogBotRequest, { role }: FilePointer): string {
  if (role === 'asset') {
    const chat = req.frogbot.config.chat;

    if (!chat.enabled) throw frogbotError('chat.attachments-off');

    return chat.assetsSlug;
  }

  const slug = req.frogbot.config.files?.slug;

  if (!slug) {
    throw new Error(
      '[frogbot] file: pointers need a files collection. Add an upload collection with `file: true`.',
    );
  }

  return slug;
}

/** Loads a pointer's document and bytes with the request user's access, never skipping it. */
export async function readPointer({ pointer, ...args }: ReadPointerProps): Promise<PointerFile> {
  return readRunFile({
    ...args,
    pointer: typeof pointer === 'string' ? parsePointer(pointer) : pointer,
    overrideAccess: false,
  });
}

export type RunFileAccess = {
  req: FrogBotRequest;
  pointer: FilePointer;
  overrideAccess: boolean;
  /** The chat the run is in. A trusted run reads `asset:` pointers only from this chat. */
  chatId?: string | number;
};

/**
 * Finds a pointer's document for a run. With `overrideAccess: false` the person's access applies.
 * A trusted run (`overrideAccess: true`) reads `asset:` pointers only from its own chat, and none
 * outside a chat.
 */
export async function findRunFile({
  req,
  pointer,
  overrideAccess,
  chatId,
  depth,
}: RunFileAccess & { depth?: number }): Promise<Pick<PointerFile, 'collection' | 'doc'>> {
  const collection = pointerCollection(req, pointer);
  const label = formatPointer(pointer);
  const { id } = pointer;

  if (pointer.role === 'file' || !overrideAccess) {
    try {
      const doc = await req.frogbot.findByID({ collection, id, depth, req, overrideAccess });

      return { collection, doc };
    } catch (error) {
      throw fileReadError(error, label);
    }
  }

  if (chatId === undefined) {
    throw frogbotError(
      'chat.file-forbidden',
      `File '${label}' is a chat attachment, and a run outside a chat (such as a schedule) can't read one. Save it to the files collection and use its file: pointer.`,
    );
  }

  const { docs } = await req.frogbot.find({
    collection,
    where: { and: [{ id: { equals: id } }, { chat: { equals: chatId } }] },
    depth: depth ?? 0,
    limit: 1,
    pagination: false,
    req,
    overrideAccess: true,
  });

  const [doc] = docs;

  if (!doc) throw frogbotError('chat.file-not-found', `File '${label}' not found in this chat.`);

  return { collection, doc };
}

/** Reads a found document's bytes from storage and names its type. */
export async function readRunFileBytes({
  req,
  pointer,
  collection,
  doc,
  maxBytes,
  timeoutMs,
}: Pick<PointerFile, 'pointer' | 'collection' | 'doc'> & {
  req: FrogBotRequest;
  maxBytes?: number;
  timeoutMs?: number;
}): Promise<PointerFile> {
  const { filename, mimeType, prefix } = doc;
  const label = formatPointer(pointer);

  if (typeof filename !== 'string') {
    throw frogbotError('chat.file-unavailable', `File '${label}' is unavailable.`);
  }

  const data = await readStoredBytes({
    req,
    collection,
    doc: {
      id: doc.id,
      filename,
      filesize: doc.filesize,
      ...(typeof prefix === 'string' ? { prefix } : {}),
    },
    label,
    signal: req.signal,
    maxBytes,
    timeoutMs,
  });

  return {
    pointer,
    collection,
    doc,
    filename,
    mimeType: typeof mimeType === 'string' ? mimeType : 'application/octet-stream',
    data,
  };
}

/**
 * Reads a pointer's document with `findRunFile`'s access rules, then its bytes from storage. The
 * read stops with the run, gives up after `timeoutMs` (30 seconds by default) and refuses a file
 * over `maxBytes`.
 */
export async function readRunFile({
  maxBytes,
  timeoutMs,
  ...access
}: RunFileAccess & { maxBytes?: number; timeoutMs?: number }): Promise<PointerFile> {
  const { req, pointer } = access;

  return readRunFileBytes({
    req,
    pointer,
    ...(await findRunFile({ ...access, depth: 0 })),
    maxBytes,
    timeoutMs,
  });
}

/** The catalog error for a failed file document read, naming the file: forbidden for a 403, else not found. */
export function fileReadError(error: unknown, label: string): Error {
  return getStatus(error) === 403
    ? frogbotError('chat.file-forbidden', `Access denied for file '${label}'.`)
    : frogbotError('chat.file-not-found', `File '${label}' not found.`);
}

function getStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;

  const status =
    'status' in error ? error.status : 'statusCode' in error ? error.statusCode : undefined;

  return typeof status === 'number' ? status : undefined;
}
