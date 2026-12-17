import { frogbotError } from '../errors/catalog.js';
import type { TypeWithID } from '../types/generated.js';
import type { FrogBotRequest } from '../types/request.js';
import { type FilePointer, parsePointer } from './pointer.js';
import { readStoredBytes } from './storedFile.js';

export type ReadPointerProps = {
  req: FrogBotRequest;
  pointer: string | FilePointer;
  /** Refuse a file over this many bytes, before reading it when its size is known. */
  maxBytes?: number;
  /** Give up on the stored read after this long. Defaults to 30 seconds. */
  timeoutMs?: number;
  /** Skip the user's access, as a trusted run does. @default false */
  overrideAccess?: boolean;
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

/** Loads a pointer's document and bytes with the request user's access, unless `overrideAccess`. */
export async function readPointer({
  req,
  pointer,
  maxBytes,
  timeoutMs,
  overrideAccess = false,
}: ReadPointerProps): Promise<PointerFile> {
  const parsed = typeof pointer === 'string' ? parsePointer(pointer) : pointer;
  const collection = pointerCollection(req, parsed);
  const label = `${parsed.role}:${parsed.id}`;

  let doc: PointerFile['doc'];

  try {
    doc = await req.frogbot.findByID({
      collection,
      id: parsed.id,
      depth: 0,
      req,
      overrideAccess,
    });
  } catch (error) {
    throw fileReadError(error, label);
  }

  const { filename, mimeType } = doc;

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
      ...(typeof doc.prefix === 'string' ? { prefix: doc.prefix } : {}),
    },
    label,
    signal: req.signal,
    maxBytes,
    timeoutMs,
  });

  return {
    pointer: parsed,
    collection,
    doc,
    filename,
    mimeType: typeof mimeType === 'string' ? mimeType : 'application/octet-stream',
    data,
  };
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
