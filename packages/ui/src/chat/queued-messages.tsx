import type { UIMessage } from 'ai';

import { Button } from '../components/button.js';
import type { ComposerQueued } from './composer/context.js';
import { messageText } from './messages.js';
import type { QueueEntry } from './use-send-queue.js';

function queuedText(queued: ComposerQueued) {
  if (queued.kind === 'command') return queued.text;

  const { attachments, prompt } = queued;

  if (prompt.text.trim()) return prompt.text;

  return attachments.length === 1 ? '1 attachment' : `${attachments.length} attachments`;
}

/** The messages waiting for the turn to end: those the server holds, then those the chat holds. */
export function QueuedMessages({
  queued,
  entries,
  busy,
  filled,
  onSteer,
  onSendNow,
  onEdit,
  onRemove,
}: {
  queued: readonly UIMessage[];
  entries: readonly QueueEntry[];
  busy: boolean;
  filled: boolean;
  onSteer?: (entry: QueueEntry) => void;
  onSendNow: (entry: QueueEntry) => void;
  onEdit: (entry: QueueEntry) => void;
  onRemove: (entry: QueueEntry) => void;
}) {
  return (
    <>
      {queued.length > 0 && (
        <div className="fb-chat__queued" role="status">
          {queued.map((message) => (
            <div key={message.id} className="fb-chat__queued-message">
              <span className="fb-chat__queued-label">Queued</span>
              <span className="fb-chat__queued-text">{messageText(message)}</span>
            </div>
          ))}
        </div>
      )}
      {entries.length > 0 && (
        <ul className="fb-chat__queued" aria-label="Queued messages">
          {entries.map((entry) => (
            <li
              key={entry.id}
              className="fb-chat__queued-message"
              data-state={entry.steering ? 'steering' : entry.paused ? 'paused' : 'queued'}
            >
              <span className="fb-chat__queued-label">
                {entry.steering ? 'Steering' : entry.paused ? 'Paused' : 'Queued'}
              </span>
              <span className="fb-chat__queued-text">{queuedText(entry.queued)}</span>
              {!entry.steering && (
                <span className="fb-chat__queued-actions">
                  {onSteer && entry.queued.kind === 'message' && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => onSteer(entry)}>
                      Steer
                    </Button>
                  )}
                  {entry.paused && !busy && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => onSendNow(entry)}
                    >
                      Send now
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={filled}
                    onClick={() => onEdit(entry)}
                  >
                    Edit
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => onRemove(entry)}>
                    Remove
                  </Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
