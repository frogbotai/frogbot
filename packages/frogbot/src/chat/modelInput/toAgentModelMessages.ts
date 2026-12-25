import type { ModelMessage, TextPart, ToolSet, UIMessage } from 'ai';
import { convertToModelMessages } from 'ai';

import { resolveModelInputs } from '../../ai/modelInputs.js';
import { resolveModel } from '../../ai/resolve.js';
import { frogbotError } from '../../errors/catalog.js';
import { mcpReplayTools } from '../../mcp/tools.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { AttachmentKind } from '../../uploads/attachmentParts.js';
import {
  attachmentKind,
  attachmentLine,
  decodeText,
  kindIsCertain,
  sentMediaType,
  textAttachment,
  unavailableMarker,
  unreadableFileMarker,
} from '../../uploads/attachmentParts.js';
import { type OfficeKind, officeKind, officeText } from '../../uploads/office/officeText.js';
import { OfficeFileError } from '../../uploads/office/zipGuard.js';
import { formatPointer } from '../../uploads/pointer.js';
import {
  type StoredCollection,
  storedCollection,
  type StoredFileReader,
  storedFileReader,
} from '../../uploads/storedFile.js';
import type { ToolFileCache } from '../../uploads/toolFiles.js';
import { loadToolFiles } from '../../uploads/toolFiles.js';
import { mentionText, pageContextText, panelContextText } from './contextParts.js';
import { dropForeignReasoning } from './foreignReasoning.js';
import type { AttachmentSlot } from './toModelInput.js';
import { boundMedia, markRepeated } from './toModelInput.js';

export type AgentModelMessagesProps = {
  req: FrogBotRequest;
  messages: UIMessage[];
  chatId?: string | number;
  model: string;
  tools: ToolSet;
  onUnavailable: 'throw' | 'marker';
  /** Read the files tools showed the model without the user's access, as a trusted run does. */
  overrideAccess?: boolean;
  toolFiles?: ToolFileCache;
};

type AssetDocument = {
  id: string | number;
  filename?: string;
  mimeType?: string;
  filesize?: number;
  sha256?: string | null;
  text?: string | null;
  prefix?: string;
  chat?: string | number | { id: string | number } | null;
};

type FileReferencePart = {
  type: 'file-reference';
  id: string | number;
  filename?: string;
  mediaType?: string;
  origin?: 'paste';
};

type UIPart = UIMessage['parts'][number];

type LoadedAsset = AssetDocument & { filename: string; mimeType: string };

type Lookup = { doc: LoadedAsset } | { error: Error };

type Reference =
  | { part: FileReferencePart; error: Error }
  | { part: FileReferencePart; doc: LoadedAsset; name: string; slot: AttachmentSlot };

type ResolvedPart = {
  part: UIPart;
  writeBack?: { id: string | number; text: string };
};

export async function toAgentModelMessages({
  req,
  messages,
  chatId,
  model,
  tools,
  onUnavailable,
  overrideAccess,
  toolFiles,
}: AgentModelMessagesProps): Promise<ModelMessage[]> {
  const parts = messages.flatMap((message) =>
    message.parts.flatMap((part) => (isFileReference(part) ? [part] : [])),
  );

  const resolved =
    parts.length === 0
      ? new Map<object, UIPart[]>()
      : await resolveReferences({ req, parts, chatId, model, onUnavailable });

  const ai = req.frogbot.config.ai;
  const uiMessages = dropForeignReasoning({
    messages: messages.map((message) => ({
      ...message,
      parts: message.parts.flatMap((part) => resolved.get(part) ?? [part]),
    })),
    model,
    resolve: (name) => (ai ? resolveModel(name, ai) : name),
  });

  const converted = await convertToModelMessages(uiMessages, {
    tools: { ...mcpReplayTools(uiMessages), ...tools },
    convertDataPart,
  });

  return (
    await loadToolFiles({
      req,
      messages: converted,
      overrideAccess,
      chatId,
      cache: toolFiles,
    })
  ).map(escapeNoticeTags);
}

const NOTICE_TAG = /<(\/?instructions-updated)/gi;

function escapeNoticeTags(message: ModelMessage): ModelMessage {
  if (message.role !== 'user') return message;

  const escape = (text: string) => text.replace(NOTICE_TAG, '&lt;$1');

  return typeof message.content === 'string'
    ? { ...message, content: escape(message.content) }
    : {
        ...message,
        content: message.content.map((part) =>
          part.type === 'text' ? { ...part, text: escape(part.text) } : part,
        ),
      };
}

const DATA_TEXT: Record<string, (data: unknown) => string | undefined> = {
  'data-mention': mentionText,
  'data-page-context': pageContextText,
  'data-panel-context': panelContextText,
  'data-paste': (data) => {
    const text = (data as { text?: unknown } | null)?.text;

    return typeof text === 'string' ? textAttachment({ origin: 'paste', text }) : undefined;
  },
};

function convertDataPart(part: { type: string; data: unknown }): TextPart | undefined {
  const text = Object.hasOwn(DATA_TEXT, part.type) ? DATA_TEXT[part.type](part.data) : undefined;

  return text === undefined ? undefined : { type: 'text', text };
}

async function resolveReferences({
  req,
  parts,
  chatId,
  model,
  onUnavailable,
}: {
  req: FrogBotRequest;
  parts: FileReferencePart[];
  chatId?: string | number;
  model: string;
  onUnavailable: 'throw' | 'marker';
}): Promise<Map<object, UIPart[]>> {
  const collection = await assetsCollection(req);
  const lookups = new Map<string | number, Lookup>();
  const references: Reference[] = [];

  for (const part of parts) {
    if (!lookups.has(part.id)) {
      lookups.set(part.id, await findAsset({ req, part, collection, chatId }));
    }

    const lookup = lookups.get(part.id)!;

    if ('error' in lookup) {
      references.push({ part, error: lookup.error });

      continue;
    }

    const name = part.filename || lookup.doc.filename;

    references.push({
      part,
      doc: lookup.doc,
      name,
      slot: assetSlot({ doc: lookup.doc, filename: name }),
    });
  }

  if (onUnavailable === 'throw') {
    for (const reference of references) {
      if ('error' in reference) throw reference.error;
    }
  }

  const slots = references.flatMap((reference) => ('slot' in reference ? [reference.slot] : []));

  markRepeated(slots);
  boundMedia({ slots, ...resolveModelInputs({ config: req.frogbot.config.ai!, model }) });

  const read = storedFileReader({ req, collection });

  const resolved = await Promise.all(
    references.map((reference) => resolvePart({ reference, read, onUnavailable })),
  );

  const transactionID = await req.transactionID;

  for (const { writeBack } of resolved) {
    if (!writeBack) continue;

    try {
      await req.frogbot.update({
        collection: collection.slug,
        id: writeBack.id,
        data: { text: writeBack.text },
        depth: 0,
        req,
        overrideAccess: true,
      });
    } catch (error) {
      if (transactionID) throw error;

      req.frogbot.logger.warn(
        { err: error, id: writeBack.id },
        '[frogbot] Failed to store the text of a file',
      );
    }
  }

  return new Map(
    references.map((reference, index) => [
      reference.part,
      'doc' in reference
        ? [
            resolved[index].part,
            {
              type: 'text',
              text: attachmentLine({
                filename: reference.name,
                pointer: formatPointer({ role: 'asset', id: reference.doc.id }),
              }),
            },
          ]
        : [resolved[index].part],
    ]),
  );
}

async function assetsCollection(req: FrogBotRequest): Promise<StoredCollection> {
  const chat = req.frogbot.config.chat;

  if (!chat.enabled) {
    throw frogbotError('chat.attachments-off');
  }

  return storedCollection({ req, slug: chat.assetsSlug });
}

async function findAsset({
  req,
  part,
  collection,
  chatId,
}: {
  req: FrogBotRequest;
  part: FileReferencePart;
  collection: StoredCollection;
  chatId?: string | number;
}): Promise<Lookup> {
  let doc: AssetDocument;

  try {
    doc = await req.frogbot.findByID({
      collection: collection.slug,
      id: part.id,
      depth: 0,
      req,
      overrideAccess: false,
      showHiddenFields: true,
    });
  } catch (error) {
    const denied = getStatus(error) === 403;

    return {
      error: denied
        ? frogbotError('chat.file-forbidden', `Access denied for file '${part.id}'.`)
        : frogbotError('chat.file-not-found', `File '${part.id}' not found.`),
    };
  }

  const { filename, mimeType } = doc;

  if (!filename || !mimeType) {
    return { error: frogbotError('chat.file-unavailable', `File '${part.id}' is unavailable.`) };
  }

  if (chatId !== undefined && !doc.chat) await linkAsset({ req, collection, id: doc.id, chatId });

  return { doc: { ...doc, filename, mimeType } };
}

async function linkAsset({
  req,
  collection,
  id,
  chatId,
}: {
  req: FrogBotRequest;
  collection: StoredCollection;
  id: string | number;
  chatId: string | number;
}) {
  const transactionID = await req.transactionID;

  try {
    await req.frogbot.update({
      collection: collection.slug,
      id,
      data: { chat: chatId },
      depth: 0,
      req,
      overrideAccess: true,
    });
  } catch (error) {
    if (transactionID) throw error;

    const current = (await req.frogbot.findByID({
      collection: collection.slug,
      id,
      depth: 0,
      req,
      overrideAccess: true,
    })) as AssetDocument;

    if (!current.chat) throw error;
  }
}

function certainKind(file: { mediaType: string; filename: string }): AttachmentKind | undefined {
  return kindIsCertain(file) ? attachmentKind(file) : undefined;
}

function assetSlot({ doc, filename }: { doc: LoadedAsset; filename: string }): AttachmentSlot {
  return {
    kind: certainKind({ mediaType: doc.mimeType, filename }),
    filename,
    size: typeof doc.filesize === 'number' ? Math.ceil(doc.filesize / 3) * 4 : undefined,
    hash: () => doc.sha256 || `asset:${doc.id}`,
  };
}

function textPart(text: string): ResolvedPart {
  return { part: { type: 'text', text } };
}

async function officePart({
  doc,
  bytes,
  kind,
  filename,
  origin,
}: {
  doc: LoadedAsset;
  bytes: Uint8Array;
  kind: OfficeKind;
  filename: string;
  origin?: 'paste';
}): Promise<ResolvedPart> {
  let text: string;

  try {
    text = await officeText({ bytes, filename: doc.filename, kind });
  } catch (error) {
    if (!(error instanceof OfficeFileError)) throw error;

    return textPart(unreadableFileMarker({ filename }));
  }

  return {
    ...textPart(textAttachment({ filename, origin, text })),
    writeBack: { id: doc.id, text },
  };
}

async function resolvePart({
  reference,
  read,
  onUnavailable,
}: {
  reference: Reference;
  read: StoredFileReader;
  onUnavailable: 'throw' | 'marker';
}): Promise<ResolvedPart> {
  if ('error' in reference) {
    return textPart(unavailableMarker({ filename: reference.part.filename }));
  }

  const { part, doc, name: filename, slot } = reference;

  if (slot.replacement !== undefined) return textPart(slot.replacement);

  if (typeof doc.text === 'string') {
    return textPart(textAttachment({ filename, origin: part.origin, text: doc.text }));
  }

  let bytes: Uint8Array;

  try {
    bytes = await read(doc);
  } catch (error) {
    if (onUnavailable === 'throw') throw error;

    return textPart(unavailableMarker({ kind: slot.kind, filename }));
  }

  const office = officeKind({ mediaType: doc.mimeType, filename: doc.filename });

  if (office) return officePart({ doc, bytes, kind: office, filename, origin: part.origin });

  const kind = attachmentKind({
    mediaType: doc.mimeType,
    filename,
    head: slot.kind ? undefined : bytes,
  });

  if (kind === 'text') {
    return textPart(textAttachment({ filename, origin: part.origin, text: decodeText(bytes) }));
  }

  const mediaType = sentMediaType({ mediaType: doc.mimeType, filename }) ?? doc.mimeType;

  return {
    part: {
      type: 'file',
      filename,
      mediaType,
      url: `data:${mediaType};base64,${Buffer.from(bytes).toString('base64')}`,
    },
  };
}

function isFileReference(part: unknown): part is FileReferencePart {
  return (
    typeof part === 'object' &&
    part !== null &&
    'type' in part &&
    part.type === 'file-reference' &&
    'id' in part &&
    (typeof part.id === 'string' || typeof part.id === 'number')
  );
}

function getStatus(error: unknown): number {
  if (!error || typeof error !== 'object') return 404;

  const status =
    'status' in error ? error.status : 'statusCode' in error ? error.statusCode : undefined;

  return status === 403 ? 403 : 404;
}
