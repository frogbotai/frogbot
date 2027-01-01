'use client';

import { useEffect, useId, useState } from 'react';

import { Alert, AlertDescription } from '../components/alert.js';
import { Button } from '../components/button.js';
import { Checkbox } from '../components/checkbox.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/dialog.js';
import type { ChatDocument, ChatPlatformAdapter, ChatVMWork } from './adapter.js';
import { losesWork, workCounts } from './unsaved-work.js';
import { UnsavedWorkAlert } from './unsaved-work-alert.js';
import { emitChatMutation } from './use-chats.js';

export type DeleteChatDialogProps = {
  adapter: ChatPlatformAdapter;
  chat: ChatDocument;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after the chat is in the trash or deleted. */
  onDeleted?: (chat: ChatDocument) => void;
};

function reasonOf(error: unknown): string {
  return error instanceof Error && !(error instanceof TypeError) && error.message
    ? error.message
    : 'That didn’t work. Check your connection and try again.';
}

/**
 * Asks before removing a chat. It goes to the trash, unless the person ticks Delete permanently, which first says what
 * its VM holds that nothing else has. When the adapter has only one of `trashChat` and `deleteChat`, that one is
 * offered. A failure is shown in the dialog, which stays open to try again.
 */
export function DeleteChatDialog({
  adapter,
  chat,
  onDeleted,
  onOpenChange,
  open,
}: DeleteChatDialogProps) {
  const [ticked, setTicked] = useState(false);
  const [vms, setVMs] = useState<ChatVMWork[] | 'failed'>();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const checkbox = useId();
  const permanent = ticked || !adapter.trashChat;
  const checking = permanent && Boolean(adapter.unsavedWork) && vms === undefined;

  const threads =
    Array.isArray(vms) && vms.some((entry) => String(entry.chat.id) !== String(chat.id));

  const atRisk = threads ? vms.filter(losesWork) : [];

  useEffect(() => {
    setTicked(false);
    setError(undefined);
  }, [chat.id, open]);

  useEffect(() => {
    if (!open) return;

    let current = true;

    setVMs(undefined);

    void adapter.unsavedWork?.(chat.id).then(
      (found) => {
        if (current) setVMs(found);
      },
      () => {
        if (current) setVMs('failed');
      },
    );

    return () => {
      current = false;
    };
  }, [adapter, chat.id, open, permanent]);

  const confirm = async () => {
    setPending(true);
    setError(undefined);

    try {
      await (permanent ? adapter.deleteChat?.(chat.id) : adapter.trashChat?.(chat.id));
      emitChatMutation();
      onDeleted?.(chat);
      onOpenChange(false);
    } catch (failure) {
      setError(reasonOf(failure));
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="fb-delete-chat-dialog">
        <DialogHeader>
          <DialogTitle>
            {permanent ? 'Delete chat permanently?' : 'Move chat to the trash?'}
          </DialogTitle>
          <DialogDescription>
            {permanent
              ? threads
                ? 'This deletes the chat, its threads and their files. It can’t be undone.'
                : 'This deletes the chat and its messages. It can’t be undone.'
              : threads
                ? 'You can restore the chat and its threads later. Their VMs stop and keep their files.'
                : Array.isArray(vms) && vms.length > 0
                  ? 'You can restore it later. Its VM stops and keeps its files.'
                  : 'You can restore it later.'}
          </DialogDescription>
        </DialogHeader>
        {adapter.trashChat && adapter.deleteChat && (
          <div className="fb-delete-chat-dialog__permanent">
            <Checkbox
              checked={ticked}
              disabled={pending}
              id={checkbox}
              onCheckedChange={(checked) => {
                setVMs(undefined);
                setError(undefined);
                setTicked(checked === true);
              }}
            />
            <label htmlFor={checkbox}>Delete permanently</label>
          </div>
        )}
        {checking && (
          <p className="fb-delete-chat-dialog__checking" role="status">
            Checking for unsaved work…
          </p>
        )}
        {permanent && atRisk.length > 0 && (
          <Alert className="fb-unsaved-work" variant="warning">
            <AlertDescription>
              {atRisk.map(({ chat: owner, vm, work }) => (
                <p key={vm.id}>
                  <strong>{owner.title || 'Untitled'}</strong>
                  <br />
                  {work ? workCounts(work) : 'We couldn’t check for unpublished work.'}
                </p>
              ))}
            </AlertDescription>
          </Alert>
        )}
        {permanent && !threads && vms && <UnsavedWorkAlert vms={vms} />}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <Button disabled={pending} onClick={() => onOpenChange(false)} variant="secondary">
            Cancel
          </Button>
          <Button
            disabled={pending || checking}
            onClick={() => void confirm()}
            variant={permanent ? 'destructive' : 'default'}
          >
            {permanent ? 'Delete permanently' : 'Move to trash'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
