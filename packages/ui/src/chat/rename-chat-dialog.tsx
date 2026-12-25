'use client';

import { useEffect, useRef, useState } from 'react';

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
  /** Called when saving the title fails; the dialog stays open with it. */
  onError?: (error: Error) => void;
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
  onError,
  onRenamed,
  title,
}: Omit<RenameChatDialogProps, 'onOpenChange' | 'open'> & { onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [opened] = useState(title);
  const [blank, setBlank] = useState(false);
  const [suggestion, setSuggestion] = useState<string>();
  const [saving, setSaving] = useState(false);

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
    const next = input.current?.value.trim();
    if (!next || !adapter.renameChat) return;
    if (next === opened) return onClose();
    setSaving(true);
    try {
      await adapter.renameChat(chatId, next);
      emitChatMutation();
      onRenamed?.(next);
      onClose();
    } catch (error) {
      onError?.(error instanceof Error ? error : new Error(String(error)));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Input
        ref={input}
        aria-label="Chat title"
        defaultValue={opened}
        onChange={(event) => setBlank(!event.target.value.trim())}
        onKeyDown={(event) => {
          if (event.key === 'Enter') void save();
        }}
      />
      {suggestion && (
        <button
          className="fb-rename-chat-dialog__suggestion fb-slide-up-1"
          onClick={() => {
            if (input.current) input.current.value = suggestion;
            setBlank(false);
          }}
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
        <Button disabled={saving || blank || !adapter.renameChat} onClick={() => void save()}>
          Save
        </Button>
      </DialogFooter>
    </>
  );
}
