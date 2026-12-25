import { useMemo } from 'react';

import { type SidePanelEntry, useSidePanel } from '../../components/side-panel-host.js';
import { useArtifact } from '../artifacts/context.js';
import type { ChatContextPart } from '../context-parts.js';

/** The entry kinds the chat panel has a view for. */
export const chatPanelKinds: readonly string[] = ['asset', 'record'];

/**
 * Whether the chat panel can show `entry` and its content named it. An entry read from `?panel=`
 * has its id as its label until then, so text from a crafted link never passes as what the person
 * has open.
 */
export function isNamedPanelEntry(entry: SidePanelEntry): boolean {
  return chatPanelKinds.includes(entry.kind) && entry.label !== entry.id;
}

/**
 * What the side panel shows, as the `contextParts` to pass a custom shell's `Chat`: only an entry
 * the chat panel has a view for, once its content named it, and never one held in memory.
 */
export function usePanelContextParts(): ChatContextPart[] {
  const entry = useSidePanel()?.entry;
  const artifact = useArtifact(entry?.kind === 'artifact' ? entry.id : undefined);
  const label = artifact.context?.label ?? artifact.record?.title ?? entry?.label;
  const selection = artifact.context?.selection;

  return useMemo<ChatContextPart[]>(
    () =>
      entry &&
      entry.data === undefined &&
      label &&
      (entry.kind === 'artifact' ? artifact.record !== undefined : isNamedPanelEntry(entry))
        ? [
            {
              type: 'data-panel-context',
              data: {
                kind: entry.kind,
                id: entry.id,
                label,
                ...(selection ? { selection } : {}),
              },
            },
          ]
        : [],
    [artifact.record, entry, label, selection],
  );
}

/** A record the chat panel shows with the app's `recordPanel`. */
export type ChatRecordPanelProps = {
  collection: string;
  id: string;
  /**
   * `'preview'` when the agent opened the record with `open_record`: the panel starts in Live Preview, where
   * the collection has it, without changing the person's saved choice of view.
   */
  view?: 'preview';
};

/** A file held in memory for an entry with no stored file, such as pasted text or a file not sent yet. */
export type ChatPanelLocalFile = { blob: Blob; name: string };

const ASSET_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The panel entry for a stored chat file, so the URL holds its pointer, as in `?panel=asset:12`. */
export function fileEntry({ id, name }: { id: number | string; name: string }): SidePanelEntry {
  return { id: String(id), kind: 'asset', label: name };
}

/** The chat asset id an `asset` entry names; a file held in memory names none. */
export function assetFromEntry(entry: SidePanelEntry): string | undefined {
  return entry.kind === 'asset' && ASSET_ID.test(entry.id) ? entry.id : undefined;
}

/** The panel entry for a file held in memory; `key` tells it apart from other local files. */
export function localFileEntry(file: ChatPanelLocalFile, key: string): SidePanelEntry {
  return { data: file, id: `local:${key}`, kind: 'asset', label: file.name };
}

/** The panel entry for a record; `view: 'preview'` opens it in Live Preview this time. */
export function recordEntry({
  collection,
  id,
  label,
  view,
}: {
  collection: string;
  id: number | string;
  label: string;
  view?: 'preview';
}): SidePanelEntry {
  return { id: `${collection}/${id}`, kind: 'record', label, ...(view ? { view } : {}) };
}

export function recordFromEntry(entry: SidePanelEntry): ChatRecordPanelProps | undefined {
  const slash = entry.id.indexOf('/');

  if (entry.kind !== 'record' || slash < 1 || slash === entry.id.length - 1) return undefined;

  return {
    collection: entry.id.slice(0, slash),
    id: entry.id.slice(slash + 1),
    ...(entry.view === 'preview' ? { view: 'preview' as const } : {}),
  };
}

export function isLocalFile(value: unknown): value is ChatPanelLocalFile {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as ChatPanelLocalFile).blob instanceof Blob &&
    typeof (value as ChatPanelLocalFile).name === 'string'
  );
}

/** A short stable key for text, for a local file entry's id. */
export function textKey(text: string): string {
  let hash = 5381;

  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 33) ^ text.charCodeAt(index);
  }

  return `${(hash >>> 0).toString(36)}${text.length.toString(36)}`;
}
