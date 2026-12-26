'use client';

import { useSidePanel } from '@frogbotai/ui';
import { fileEntry, recordEntry, useChatProvider } from '@frogbotai/ui/chat';

import type { Item } from './choices.js';

const ASSET = /^asset:(.+)$/;

/** The chat file a pointer such as `asset:12` names. */
export function assetId(pointer: string | undefined): string | undefined {
  return pointer ? ASSET.exec(pointer)?.[1] : undefined;
}

/**
 * Opens a file beside the chat: a chat file by its pointer, a record in the record panel.
 * Undefined when neither can open it.
 */
export function useOpen(file: Item & { filename?: string }): (() => void) | undefined {
  const panel = useSidePanel();
  const provider = useChatProvider();

  if (!panel) return undefined;

  const { collection, id } = file;
  const asset = assetId(file.pointer);
  const name = file.filename || file.alt || `File ${id}`;

  if (asset) return () => void panel.open(fileEntry({ id: asset, name }));

  return provider?.recordPanel
    ? () => void panel.open(recordEntry({ collection, id, label: name }))
    : undefined;
}
