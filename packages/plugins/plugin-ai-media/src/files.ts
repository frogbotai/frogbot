import type { ToolCtx } from 'frogbot';
import {
  parsePointer,
  pointerCollection,
  readStoredBytes,
  toPayloadRequest,
} from 'frogbot/internal';
import { saveChatAsset } from 'frogbot/tools';
import { executeAccess } from 'payload';

import type { MediaDestination, MediaFile, MediaReference } from './types.js';

const MAX_REFERENCE_BYTES = 20 * 1024 * 1024;

/** Where a call saves its files, resolved before the provider is called. */
export type SaveTarget =
  | { kind: 'chat'; collection: string }
  | { kind: 'collection'; collection: string; data: Record<string, unknown> };

function uploadCollection(ctx: ToolCtx, slug: string) {
  const config = toPayloadRequest(ctx.req).payload.collections[slug]?.config;

  return config?.upload ? config : undefined;
}

/** The chat's private files, when the run is in a chat. */
export function chatTarget(ctx: ToolCtx): SaveTarget | undefined {
  const chat = ctx.req.frogbot.config.chat;

  return chat.enabled && ctx.agent.chatId !== undefined
    ? { kind: 'chat', collection: chat.assetsSlug }
    : undefined;
}

type Field = {
  name?: unknown;
  required?: unknown;
  defaultValue?: unknown;
  hooks?: { beforeValidate?: unknown[]; beforeChange?: unknown[] };
};

function missingFields(
  config: NonNullable<ReturnType<typeof uploadCollection>>,
  data: Record<string, unknown>,
): string[] {
  if (config.hooks?.beforeValidate?.length || config.hooks?.beforeChange?.length) return [];

  return (config.fields as Field[]).flatMap((field) =>
    typeof field.name === 'string' &&
    field.required === true &&
    field.defaultValue === undefined &&
    !field.hooks?.beforeValidate?.length &&
    !field.hooks?.beforeChange?.length &&
    (data[field.name] === undefined || data[field.name] === null)
      ? [field.name]
      : [],
  );
}

function acceptsKind(config: NonNullable<ReturnType<typeof uploadCollection>>, kind: string) {
  const upload = typeof config.upload === 'object' ? config.upload : {};
  const types = (upload as { mimeTypes?: unknown }).mimeTypes;

  return (
    !Array.isArray(types) ||
    types.length === 0 ||
    types.some(
      (type) => typeof type === 'string' && (type === '*/*' || type.startsWith(`${kind}/`)),
    )
  );
}

/**
 * Resolves the destination and checks, as far as it can before anything is paid for, that a file
 * can be saved there: the run may create a record, the collection takes this kind of file, and
 * `data` fills every required field.
 */
export async function saveTarget<TInput>(
  ctx: ToolCtx,
  destination: MediaDestination<TInput> | undefined,
  input: TInput,
  kind: 'image' | 'video' = 'image',
): Promise<SaveTarget> {
  if (!destination) {
    const chat = chatTarget(ctx);

    if (!chat) {
      throw new Error(
        'There is no chat to save the file in. Set `destination` on the tool to save outside a chat.',
      );
    }

    return chat;
  }

  const { collection } = destination;
  const config = uploadCollection(ctx, collection);

  if (!config) throw new Error(`"${collection}" isn't an upload collection.`);

  if (!acceptsKind(config, kind)) throw new Error(`"${collection}" doesn't take ${kind} files.`);

  const data =
    typeof destination.data === 'function'
      ? await destination.data({ req: ctx.req, input })
      : (destination.data ?? {});

  const record = { ...(data as Record<string, unknown>) };
  const missing = missingFields(config, record);

  if (missing.length) {
    throw new Error(
      `A file in "${collection}" needs ${missing.join(', ')}; set ${missing.length === 1 ? 'it' : 'them'} in the tool's \`destination.data\`.`,
    );
  }

  if (!ctx.overrideAccess) {
    const allowed = await executeAccess(
      { data: record, disableErrors: true, req: toPayloadRequest(ctx.req), slug: collection },
      config.access.create,
    );

    if (!allowed) throw new Error(`You can't create files in "${collection}".`);
  }

  return { kind: 'collection', collection, data: record };
}

/** A reference's file, read as the run's user. */
export type ReferenceFile = { data: Uint8Array; mimeType: string; filename: string };

function referenceLabel(reference: MediaReference): string {
  return 'collection' in reference ? `${reference.collection}/${reference.id}` : reference.pointer;
}

function resolveReference(
  ctx: ToolCtx,
  reference: MediaReference,
): { collection: string; id: number | string } | undefined {
  if ('collection' in reference) return reference;

  try {
    const pointer = parsePointer(reference.pointer);

    return { collection: pointerCollection(ctx.req, pointer), id: pointer.id };
  } catch {
    return undefined;
  }
}

/**
 * Reads each reference as the run's user, with access checked even in a run that skips it, before
 * the provider is called. A file the user can't read fails the same way as one that doesn't exist.
 */
export async function readReferences(
  ctx: ToolCtx,
  references: readonly MediaReference[],
  kind: 'image' | 'media',
): Promise<ReferenceFile[]> {
  const files: ReferenceFile[] = [];

  for (const reference of references) {
    const resolved = resolveReference(ctx, reference);
    const label = referenceLabel(reference);
    const missing = new Error(`Reference ${label} isn't a file you can read.`);

    if (!resolved || !uploadCollection(ctx, resolved.collection)) throw missing;

    const { collection, id } = resolved;
    const doc = await ctx.req.frogbot
      .findByID({ collection, id, depth: 0, overrideAccess: false, req: ctx.req })
      .catch(() => undefined);

    const filename = doc?.filename;
    const mimeType = typeof doc?.mimeType === 'string' ? doc.mimeType : '';

    if (!doc || typeof filename !== 'string') throw missing;

    if (kind === 'image' && !mimeType.startsWith('image/')) {
      throw new Error(`Reference ${label} is ${mimeType || 'not an image'}; use an image.`);
    }

    const data = await readStoredBytes({
      req: ctx.req,
      collection,
      doc: {
        id: doc.id,
        filename,
        filesize: doc.filesize,
        ...(typeof doc.prefix === 'string' ? { prefix: doc.prefix } : {}),
      },
      label,
      signal: ctx.abortSignal,
      maxBytes: MAX_REFERENCE_BYTES,
    });

    files.push({ data, mimeType, filename });
  }

  return files;
}

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
};

/** A filename from the file's alt text, such as `frog-on-a-leaf-2.png`. */
export function mediaFilename(alt: string, mimeType: string, index: number, count: number): string {
  const stem =
    alt
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60)
      .replace(/-+$/, '') || 'image';

  const extension =
    EXTENSIONS[mimeType] ?? mimeType.split('/')[1]?.replace(/[^a-z0-9]/g, '') ?? 'bin';

  return `${stem}${count > 1 ? `-${index + 1}` : ''}.${extension}`;
}

function size(value: unknown): number | undefined {
  return typeof value === 'number' && value > 0 ? value : undefined;
}

/** Saves one generated file where `target` says, through the ordinary upload path. */
export async function saveFile(
  ctx: ToolCtx,
  target: SaveTarget,
  file: { data: Uint8Array; mimeType: string; filename: string; alt: string },
): Promise<MediaFile> {
  const { alt, data, filename, mimeType } = file;

  if (target.kind === 'chat') {
    const asset = await saveChatAsset({ ctx, filename, mimeType, data });
    const doc: Record<string, unknown> = asset;

    return {
      id: asset.id,
      collection: target.collection,
      pointer: asset.pointer,
      filename: asset.filename,
      alt,
      ...dimensions(doc),
    };
  }

  const buffer = Buffer.from(data);
  const doc = await ctx.req.frogbot.create({
    collection: target.collection,
    data: target.data,
    file: { data: buffer, mimetype: mimeType, name: filename, size: buffer.byteLength },
    depth: 0,
    overrideAccess: ctx.overrideAccess,
    req: ctx.req,
  });

  const files = ctx.req.frogbot.config.files?.slug;

  return {
    id: doc.id,
    collection: target.collection,
    ...(files === target.collection ? { pointer: `file:${doc.id}` } : {}),
    filename: typeof doc.filename === 'string' ? doc.filename : filename,
    alt,
    ...dimensions(doc),
  };
}

function dimensions(doc: Record<string, unknown>): { width?: number; height?: number } {
  const width = size(doc.width);
  const height = size(doc.height);

  return width && height ? { width, height } : {};
}
