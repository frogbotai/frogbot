import type { ChatId, ChatPlatformAdapter, StoredAttachment } from './adapter.js';

type ReadAttachment = NonNullable<ChatPlatformAdapter['readAttachment']>;

/** What an attachment's tile shows. `url` is empty when only the side panel can open the file. */
export type AttachmentTile =
  StoredAttachment | { filename: string; mediaType: string; filesize?: number; url: string };

export type ReadAttachmentTile = (
  id: ChatId,
  options: {
    signal: AbortSignal;
    /** The side panel opens the file, so its tile needs no link. */
    opens: boolean;
  },
) => Promise<AttachmentTile>;

const tileReaders = new WeakMap<ReadAttachment, ReadAttachmentTile>();

/**
 * Pairs `readAttachment` with a reader that leaves out bytes a tile doesn't draw. The pair is by
 * function, so an app's own or wrapped `readAttachment` is always the one called.
 */
export function withTileReader(
  readAttachment: ReadAttachment,
  readTile: ReadAttachmentTile,
): ReadAttachment {
  tileReaders.set(readAttachment, readTile);

  return readAttachment;
}

export async function readAttachmentTile(
  adapter: ChatPlatformAdapter,
  id: ChatId,
  options: Parameters<ReadAttachmentTile>[1],
): Promise<AttachmentTile | undefined> {
  const readTile = adapter.readAttachment && tileReaders.get(adapter.readAttachment);

  return readTile
    ? readTile(id, options)
    : adapter.readAttachment?.(id, { signal: options.signal });
}
