import { frogbotError } from '../errors/catalog.js';
import type { TypeWithID } from '../types/generated.js';
import type { FrogBotRequest } from '../types/request.js';
import { type FilePointer, formatPointer } from './pointer.js';
import { fileReadError, pointerCollection } from './readPointer.js';
import { readStoredBytes } from './storedFile.js';

type RunFileDoc = TypeWithID & Record<string, unknown>;

export type RunFileAccess = {
  req: FrogBotRequest;
  pointer: FilePointer;
  overrideAccess: boolean;
  /** The chat the run is in. A trusted run reads `asset:` pointers only from this chat. */
  chatId?: string | number;
};

/** A file a run read through its pointer: its document, name, type and bytes. */
export type RunFile = {
  collection: string;
  doc: RunFileDoc;
  filename: string;
  mimeType: string;
  data: Buffer;
};

async function readDoc(label: string, read: () => Promise<RunFileDoc>): Promise<RunFileDoc> {
  try {
    return await read();
  } catch (error) {
    throw fileReadError(error, label);
  }
}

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
}: RunFileAccess & { depth?: number }): Promise<{ collection: string; doc: RunFileDoc }> {
  const collection = pointerCollection(req, pointer);
  const label = formatPointer(pointer);
  const { id } = pointer;

  if (pointer.role === 'file' || !overrideAccess) {
    const doc = await readDoc(label, () =>
      req.frogbot.findByID({ collection, id, depth, req, overrideAccess }),
    );

    return { collection, doc };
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
  collection,
  doc,
  label,
  maxBytes,
  timeoutMs,
}: {
  req: FrogBotRequest;
  collection: string;
  doc: RunFileDoc;
  label: string;
  maxBytes?: number;
  timeoutMs?: number;
}): Promise<RunFile> {
  const { filename, mimeType, prefix } = doc;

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
}: RunFileAccess & { maxBytes?: number; timeoutMs?: number }): Promise<RunFile> {
  const { collection, doc } = await findRunFile({ ...access, depth: 0 });

  return readRunFileBytes({
    req: access.req,
    collection,
    doc,
    label: formatPointer(access.pointer),
    maxBytes,
    timeoutMs,
  });
}
