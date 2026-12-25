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
};

export function ChatHistoryActions({
  adapter,
  chat,
  children,
  onDeleted,
}: ChatHistoryActionsProps) {
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const deletable = Boolean(adapter.trashChat ?? adapter.deleteChat);

  return (
    <>
      <ChatRowActions
        onDelete={deletable ? () => setDeleteOpen(true) : undefined}
        onExport={
          adapter.exportChat
            ? () => void adapter.exportChat?.(chat.id).catch(() => undefined)
            : undefined
        }
        onRename={adapter.renameChat ? () => setRenameOpen(true) : undefined}
      >
        {children}
      </ChatRowActions>
      {adapter.renameChat && (
        <RenameChatDialog
          adapter={adapter}
          chatId={chat.id}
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
