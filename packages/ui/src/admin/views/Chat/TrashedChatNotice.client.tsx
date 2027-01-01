'use client';

import { useState } from 'react';

import type { ChatPlatformAdapter } from '../../../chat/adapter.js';
import { emitChatMutation } from '../../../chat/use-chats.js';
import { Button } from '../../../components/button.js';
import { useNotify } from '../notify.js';

/** Replaces the composer on a chat that is in the trash, and offers to restore it. */
export function TrashedChatNotice({
  adapter,
  chatId,
  onRestored,
}: {
  adapter: ChatPlatformAdapter;
  chatId: string | number;
  onRestored: (chatId: string | number) => void;
}) {
  const notify = useNotify();
  const [restoring, setRestoring] = useState(false);

  const restore = async () => {
    setRestoring(true);

    try {
      await adapter.restoreChat?.(chatId);
      emitChatMutation();
      onRestored(chatId);
    } catch (error) {
      notify.error(error);
      setRestoring(false);
    }
  };

  return (
    <div className="fb-channel-notice">
      <div className="fb-channel-notice__text">
        <p className="fb-channel-notice__title">This chat is in the trash.</p>
        <p className="fb-channel-notice__description">Restore it to keep going.</p>
      </div>
      <Button
        disabled={restoring}
        onClick={() => void restore()}
        size="sm"
        type="button"
        variant="secondary"
      >
        Restore
      </Button>
    </div>
  );
}
