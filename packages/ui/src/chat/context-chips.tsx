'use client';

import { Button } from '../components/button.js';
import CloseIcon from '../icons/icons/CloseIcon.js';

/** A part `Chat` sends with every message, shown as a removable chip named by `data.label`. */
export type ChatContextPart = {
  type: `data-${string}`;
  data: { label: string } & Record<string, unknown>;
};

export function contextPartKey(part: ChatContextPart): string {
  return JSON.stringify(part);
}

/** The composer's chips for the context sent with the next message, each with a remove button. */
export function ContextChips({
  onRemove,
  parts,
}: {
  onRemove: (part: ChatContextPart) => void;
  parts: readonly ChatContextPart[];
}) {
  if (!parts.length) return null;

  return (
    <ul aria-label="Context" className="fb-context-chips">
      {parts.map((part) => (
        <li className="fb-context-chips__chip" key={contextPartKey(part)}>
          <span className="fb-context-chips__label" title={part.data.label}>
            {part.data.label}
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
      ))}
    </ul>
  );
}
