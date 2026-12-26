import type { UIMessage } from 'ai';
import { type ComponentType, memo } from 'react';

import type { MessageActionsSlotProps } from './chat.js';
import type { ComposerMention, ComposerPrompt } from './composer/prompt.js';
import { isFlagPart, renderFlagPart } from './flag-parts.js';
import { LengthStopNotice, stoppedOnLength } from './length-stop-notice.js';
import { LinkedRecords } from './linked-records.js';
import { Message } from './message.js';
import { MessageActions } from './message-actions.js';
import { MessageEditor } from './message-editor.js';
import { MessageParts } from './message-parts.js';
import { messageText } from './messages.js';
import { SourceList } from './source-list.js';
import { speechText } from './speech-text.js';
import type { ReadAloud } from './use-read-aloud.js';

function messagePrompt(message: UIMessage): ComposerPrompt {
  const mentions = message.parts.flatMap((part) =>
    part.type === 'data-mention' ? [part.data as ComposerMention] : [],
  );

  return { text: messageText(message), mentions };
}

type ActionsSlot = ComponentType<MessageActionsSlotProps> | false;

type ChatMessageProps = {
  message: UIMessage;
  pending: boolean;
  streaming: boolean;
  timestamp?: number | string;
  readAloud?: ReadAloud;
  editing: boolean;
  onEdit?: () => void;
  onEditCancel?: () => void;
  onEditSubmit?: (prompt: ComposerPrompt) => Promise<void>;
  onBranch?: () => void;
  UserMessageActions?: ActionsSlot;
  AssistantMessageActions?: ActionsSlot;
};

function isSettled(before: ChatMessageProps, after: ChatMessageProps) {
  if (!after.pending || after.streaming) return false;

  const keys = Object.keys(after) as Array<keyof ChatMessageProps>;

  return keys.every((key) => Object.is(before[key], after[key]));
}

/**
 * One message of the thread with its actions row, or its editor while it is edited. While a reply
 * streams, only its own row and rows whose props change render again: the AI SDK changes the
 * streaming message in place, so that row never compares equal.
 */
export const ChatMessage = memo(function ChatMessage({
  message,
  pending,
  streaming,
  timestamp,
  readAloud,
  editing,
  onEdit,
  onEditCancel,
  onEditSubmit,
  onBranch,
  UserMessageActions,
  AssistantMessageActions,
}: ChatMessageProps) {
  const text = messageText(message);
  const defaultActions = !streaming ? (
    <MessageActions
      text={text}
      timestamp={timestamp}
      timestampPlacement={message.role === 'user' ? 'start' : 'end'}
      onBranch={onBranch}
      onEdit={onEdit}
      readAloud={
        readAloud && speechText(text)
          ? {
              active: readAloud.activeId === message.id && readAloud.status !== 'idle',
              error: readAloud.error?.id === message.id ? readAloud.error.message : undefined,
              onToggle: () => readAloud.toggle(message.id, text),
            }
          : undefined
      }
    />
  ) : null;

  const MessageActionsSlot =
    message.role === 'user'
      ? UserMessageActions
      : message.role === 'assistant'
        ? AssistantMessageActions
        : false;

  const actions =
    editing || MessageActionsSlot === false ? null : MessageActionsSlot ? (
      <MessageActionsSlot message={message} pending={pending} defaultActions={defaultActions} />
    ) : (
      defaultActions
    );

  return (
    <Message
      role={message.role}
      actions={actions}
      className={editing ? 'fb-message--editing' : undefined}
    >
      {editing && onEditCancel && onEditSubmit ? (
        <MessageEditor
          initialValue={messagePrompt(message)}
          onCancel={onEditCancel}
          onSubmit={onEditSubmit}
        />
      ) : (
        <LinkedRecords>
          <MessageParts
            id={message.id}
            parts={message.parts}
            role={message.role}
            dataRenderer={(part) => (isFlagPart(part) ? renderFlagPart : undefined)}
          />
          <SourceList parts={message.parts} />
          {stoppedOnLength(message) && <LengthStopNotice />}
        </LinkedRecords>
      )}
    </Message>
  );
}, isSettled);
