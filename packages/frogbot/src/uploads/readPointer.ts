import { frogbotError } from '../errors/catalog.js';
import type { TypeWithID } from '../types/generated.js';
import type { FrogBotRequest } from '../types/request.js';
import { type FilePointer, parsePointer } from './pointer.js';
import { storedCollection, storedFileReader } from './storedFile.js';

export type ReadPointerProps = {
  req: FrogBotRequest;
  pointer: string | FilePointer;
};

/** A file read through its pointer: its document, name, type and bytes. */
export type PointerFile = {
  pointer: FilePointer;
  collection: string;
  doc: TypeWithID & Record<string, unknown>;
  filename: string;
  mimeType: string;
  data: Uint8Array;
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
export async function readPointer({ req, pointer }: ReadPointerProps): Promise<PointerFile> {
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
      overrideAccess: false,
    });
  } catch (error) {
    throw getStatus(error) === 403
      ? frogbotError('chat.file-forbidden', `Access denied for file '${label}'.`)
      : frogbotError('chat.file-not-found', `File '${label}' not found.`);
  }

  const { filename, mimeType } = doc;

  if (typeof filename !== 'string' || typeof mimeType !== 'string') {
    throw frogbotError('chat.file-unavailable', `File '${label}' is unavailable.`);
  }

  const read = storedFileReader({
    req,
    collection: await storedCollection({ req, slug: collection }),
  });

  const prefix = typeof doc.prefix === 'string' ? doc.prefix : undefined;
  const data = await read({ id: doc.id, filename, ...(prefix ? { prefix } : {}) });

  return { pointer: parsed, collection, doc, filename, mimeType, data };
}

function getStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;

  const status =
    'status' in error ? error.status : 'statusCode' in error ? error.statusCode : undefined;

  return typeof status === 'number' ? status : undefined;
}
