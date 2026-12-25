'use client';

import type { ReactElement, ReactNode } from 'react';
import { useState } from 'react';

import type { ChatDocument, ChatPlatformAdapter } from './adapter.js';
import { ChatRowActions } from './chat-row-actions.js';
import { DeleteChatDialog } from './delete-chat-dialog.js';
import { RenameChatDialog } from './rename-chat-dialog.js';

export type ChatHistoryActionsProps = {
  children: ReactElement<{ children?: ReactNode }>;
  chat: ChatDocument;
  adapter: ChatPlatformAdapter;
  onDeleted?: (chat: ChatDocument) => void;
  /** Called when renaming or exporting the chat fails. A failed delete shows in its dialog. */
  onError?: (error: Error) => void;
};

export function ChatHistoryActions({
  adapter,
  chat,
  children,
  onDeleted,
  onError,
}: ChatHistoryActionsProps) {
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const deletable = Boolean(adapter.trashChat ?? adapter.deleteChat);

  const report = (error: unknown) =>
    onError?.(error instanceof Error ? error : new Error(String(error)));

  const exportChat = async () => {
    try {
      await adapter.exportChat?.(chat.id);
    } catch (error) {
      report(error);
    }
  };

  return (
    <>
      <ChatRowActions
        onDelete={deletable ? () => setDeleteOpen(true) : undefined}
        onExport={adapter.exportChat ? () => void exportChat() : undefined}
        onRename={adapter.renameChat ? () => setRenameOpen(true) : undefined}
      >
        {children}
      </ChatRowActions>
      {adapter.renameChat && (
        <RenameChatDialog
          adapter={adapter}
          chatId={chat.id}
          onError={onError}
          onOpenChange={setRenameOpen}
          open={renameOpen}
          title={chat.title || 'Untitled'}
        />
      )}
      {deletable && (
        <DeleteChatDialog
          adapter={adapter}
          chat={chat}
          onDeleted={onDeleted}
          onOpenChange={setDeleteOpen}
          open={deleteOpen}
        />
      )}
    </>
  );
}
