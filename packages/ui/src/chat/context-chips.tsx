'use client';

import { Button } from '../components/button.js';
import CloseIcon from '../icons/icons/CloseIcon.js';

/**
 * A part `Chat` sends with every message, shown as a removable chip named by `data.label`. A part
 * with `data.selection` shows the selected text too, and is sent once: the chip goes away after
 * the message it went with, until the person selects something else. The side panel's own
 * `data-panel-context` part is the exception: see `isPanelPointer`.
 */
export type ChatContextPart = {
  type: `data-${string}`;
  data: { label: string } & Record<string, unknown>;
};

export function contextPartKey(part: ChatContextPart): string {
  return JSON.stringify(part);
}

/** The text the person selected that `part` carries, if any. */
export function contextSelection(part: ChatContextPart): string | undefined {
  const { selection } = part.data;

  return typeof selection === 'string' && selection.trim() ? selection.trim() : undefined;
}

/**
 * Whether `part` is what the side panel shows. The panel beside the chat already names it, so it
 * shows no chip in the composer and goes with every message while the panel is open, without any
 * selected text.
 */
export function isPanelPointer(part: ChatContextPart): boolean {
  return part.type === 'data-panel-context';
}

/** `part` without the text the person selected. */
export function withoutSelection(part: ChatContextPart): ChatContextPart {
  const { selection: _selection, ...data } = part.data;

  return { ...part, data };
}

const QUOTE_LIMIT = 40;

/**
 * The composer's chips for the context sent with the next message, each with a remove button. The
 * side panel's `data-panel-context` part shows no chip.
 */
export function ContextChips({
  onRemove,
  parts,
}: {
  onRemove: (part: ChatContextPart) => void;
  parts: readonly ChatContextPart[];
}) {
  const shown = parts.filter((part) => !isPanelPointer(part));

  if (!shown.length) return null;

  return (
    <ul aria-label="Context" className="fb-context-chips">
      {shown.map((part) => {
        const selection = contextSelection(part);
        const quote =
          selection && selection.length > QUOTE_LIMIT
            ? `${selection.slice(0, QUOTE_LIMIT).trimEnd()}…`
            : selection;

        return (
          <li className="fb-context-chips__chip" key={contextPartKey(part)}>
            <span
              className="fb-context-chips__label"
              title={selection ? `${part.data.label}\n“${selection}”` : part.data.label}
            >
              {part.data.label}
              {quote ? <span className="fb-context-chips__quote"> · “{quote}”</span> : null}
            </span>
            <Button
              aria-label={`Remove ${part.data.label}`}
              className="fb-context-chips__remove"
              onClick={() => onRemove(part)}
              size="icon"
              type="button"
              variant="ghost"
            >
              <CloseIcon aria-hidden />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
