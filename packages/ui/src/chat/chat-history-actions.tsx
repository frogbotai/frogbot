'use client';

import type { ReactElement, ReactNode } from 'react';
import { useState } from 'react';

import { ConfirmationDialog } from '../components/confirmation-dialog.js';
import type { ChatDocument, ChatPlatformAdapter } from './adapter.js';
import { ChatRowActions } from './chat-row-actions.js';
import { RenameChatDialog } from './rename-chat-dialog.js';
import { emitChatMutation } from './use-chats.js';

export type ChatHistoryActionsProps = {
  children: ReactElement<{ children?: ReactNode }>;
  chat: ChatDocument;
  adapter: ChatPlatformAdapter;
  onDeleted?: (chat: ChatDocument) => void;
  /** Called when renaming, exporting or deleting the chat fails. */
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
  const [deleting, setDeleting] = useState(false);

  const report = (error: unknown) =>
    onError?.(error instanceof Error ? error : new Error(String(error)));

  const remove = async () => {
    if (!adapter.deleteChat) return;

    setDeleting(true);

    try {
      await adapter.deleteChat(chat.id);
      emitChatMutation();
      onDeleted?.(chat);
    } catch (error) {
      report(error);
    } finally {
      setDeleting(false);
    }
  };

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
        onDelete={adapter.deleteChat ? () => setDeleteOpen(true) : undefined}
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
      {adapter.deleteChat && (
        <ConfirmationDialog
          description="This permanently deletes the chat and its messages."
          loadingText="Deleting chat..."
          onConfirm={() => void remove()}
          onOpenChange={setDeleteOpen}
          open={deleteOpen}
          primaryButtonText="Delete"
          secondaryButtonText="Cancel"
          showLoadingOverlay={deleting}
          title="Delete chat?"
        />
      )}
    </>
  );
}
