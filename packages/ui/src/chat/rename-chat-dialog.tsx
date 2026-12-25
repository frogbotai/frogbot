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

export function RenameChatDialog({
  adapter,
  chatId,
  onError,
  onOpenChange,
  onRenamed,
  open,
  title,
}: RenameChatDialogProps) {
  const [value, setValue] = useState(title);
  const [suggestion, setSuggestion] = useState<string>();
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    let current = true;
    setValue(title);
    setSuggestion(undefined);

    void adapter
      .suggestChatTitle?.(chatId)
      .then((next) => {
        if (current) setSuggestion(next);
      })
      .catch(() => undefined);

    return () => {
      current = false;
    };
  }, [adapter, chatId, open, title]);

  const save = async () => {
    const next = value.trim();
    if (!next || !adapter.renameChat) return;
    setSaving(true);
    try {
      await adapter.renameChat(chatId, next);
      emitChatMutation();
      onRenamed?.(next);
      onOpenChange(false);
    } catch (error) {
      onError?.(error instanceof Error ? error : new Error(String(error)));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="fb-rename-chat-dialog"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          input.current?.focus();
          input.current?.select();
        }}
      >
        <DialogHeader>
          <DialogTitle>Rename chat</DialogTitle>
          <DialogDescription>Choose a clear name for this conversation.</DialogDescription>
        </DialogHeader>
        <Input
          ref={input}
          aria-label="Chat title"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void save();
          }}
        />
        {suggestion && (
          <button
            className="fb-rename-chat-dialog__suggestion fb-slide-up-1"
            onClick={() => setValue(suggestion)}
            type="button"
          >
            <MagicWandIcon />
            <span>{suggestion}</span>
          </button>
        )}
        <DialogFooter>
          <Button disabled={saving} onClick={() => onOpenChange(false)} variant="outline">
            Cancel
          </Button>
          <Button
            disabled={saving || !value.trim() || !adapter.renameChat}
            onClick={() => void save()}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
