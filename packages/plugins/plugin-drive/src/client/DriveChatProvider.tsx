'use client';

import { ChatExtensionsProvider, type MentionSource } from '@frogbotai/ui/chat';
import { FileIcon } from '@frogbotai/ui/icons';
import { type ReactNode, useMemo, useRef, useState } from 'react';

import { createRestDriveAdapter, type DriveAdapter } from './adapter.js';
import { FolderPicker } from './FolderPicker.js';

type Pending = { file: File; resolve: () => void; reject: (error: unknown) => void };

/** The `@` source for Drive files: names matching what's typed, or the person's recent files. */
export function driveMentionSource(adapter: DriveAdapter): MentionSource {
  return {
    id: 'drive',
    search: async (query, { signal }) => {
      const { items } = await adapter.browse(
        query ? { q: query, kind: 'file' } : { view: 'recent' },
        signal,
      );

      return items
        .filter((item) => item.kind === 'file')
        .slice(0, 8)
        .map((item) => ({
          id: `file:${item.id}`,
          label: item.name,
          description: 'Drive',
          icon: <FileIcon aria-hidden />,
        }));
    },
  };
}

/**
 * Adds Drive to every chat inside it: `@` names Drive files the person can open, and Save to
 * Drive asks which folder before it saves a document or an attachment there.
 */
export function DriveChatProvider({
  apiRoute,
  children,
}: {
  apiRoute?: string;
  children?: ReactNode;
}) {
  const adapter = useMemo(() => createRestDriveAdapter({ apiRoute }), [apiRoute]);
  const mentionSources = useMemo(() => [driveMentionSource(adapter)], [adapter]);
  const [pending, setPending] = useState<Pending>();
  const latest = useRef<Pending | undefined>(undefined);

  latest.current = pending;

  const saveFile = useMemo(
    () => (file: File) =>
      new Promise<void>((resolve, reject) => {
        latest.current?.reject(new DOMException('Replaced by another save', 'AbortError'));
        setPending({ file, resolve, reject });
      }),
    [],
  );

  return (
    <ChatExtensionsProvider
      mentionSources={mentionSources}
      saveFile={saveFile}
      saveFileLabel="Save to Drive"
    >
      {children}
      <FolderPicker
        adapter={adapter}
        confirmLabel="Save here"
        description={pending ? `“${pending.file.name}” is saved as a copy you own.` : undefined}
        onOpenChange={(open) => {
          if (open || !latest.current) return;

          latest.current.reject(new DOMException('Cancelled', 'AbortError'));
          setPending(undefined);
        }}
        onPick={async (folder) => {
          const current = latest.current;

          if (!current) return;

          latest.current = undefined;
          setPending(undefined);

          try {
            await adapter.upload(current.file, folder ?? undefined);
            current.resolve();
          } catch (error) {
            current.reject(error);
          }
        }}
        open={pending !== undefined}
        title="Save to Drive"
      />
    </ChatExtensionsProvider>
  );
}
