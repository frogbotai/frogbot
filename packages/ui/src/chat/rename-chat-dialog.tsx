'use client';

import { useEffect, useState } from 'react';

import { Button } from '../components/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/dialog.js';
import { Input } from '../components/input.js';
import MagicWandIcon from '../icons/icons/MagicWandIcon.js';
import type { ChatId, ChatPlatformAdapter } from './adapter.js';
import { emitChatMutation } from './use-chats.js';

export type RenameChatDialogProps = {
  adapter: ChatPlatformAdapter;
  chatId: ChatId;
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRenamed?: (title: string) => void;
};

export function RenameChatDialog({ onOpenChange, open, ...form }: RenameChatDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="fb-rename-chat-dialog">
        <DialogHeader>
          <DialogTitle>Rename chat</DialogTitle>
          <DialogDescription>Choose a clear name for this conversation.</DialogDescription>
        </DialogHeader>
        <RenameChatForm {...form} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function RenameChatForm({
  adapter,
  chatId,
  onClose,
  onRenamed,
  title,
}: Omit<RenameChatDialogProps, 'onOpenChange' | 'open'> & { onClose: () => void }) {
  const [typed, setTyped] = useState<string>();
  const [suggestion, setSuggestion] = useState<string>();
  const [saving, setSaving] = useState(false);
  const value = typed ?? title;

  useEffect(() => {
    let current = true;

    void adapter
      .suggestChatTitle?.(chatId)
      .then((next) => {
        if (current) setSuggestion(next);
      })
      .catch(() => undefined);

    return () => {
      current = false;
    };
  }, [adapter, chatId]);

  const save = async () => {
    const next = value.trim();
    if (!next || !adapter.renameChat) return;
    setSaving(true);
    try {
      await adapter.renameChat(chatId, next);
      emitChatMutation();
      onRenamed?.(next);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Input
        aria-label="Chat title"
        value={value}
        onChange={(event) => setTyped(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') void save();
        }}
      />
      {suggestion && (
        <button
          className="fb-rename-chat-dialog__suggestion fb-slide-up-1"
          onClick={() => setTyped(suggestion)}
          type="button"
        >
          <MagicWandIcon />
          <span>{suggestion}</span>
        </button>
      )}
      <DialogFooter>
        <Button disabled={saving} onClick={onClose} variant="outline">
          Cancel
        </Button>
        <Button
          disabled={saving || !value.trim() || !adapter.renameChat}
          onClick={() => void save()}
        >
          Save
        </Button>
      </DialogFooter>
    </>
  );
}
