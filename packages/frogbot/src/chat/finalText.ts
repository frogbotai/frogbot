import type { UIMessage } from 'ai';

/** The text after the reply's last tool call or other non-text part: its final answer. */
export function finalText(reply: UIMessage | undefined): string {
  const parts = reply?.parts ?? [];
  const last = [...parts]
    .reverse()
    .findIndex(({ type }) => type !== 'text' && type !== 'reasoning');

  return parts
    .slice(last === -1 ? 0 : parts.length - last)
    .flatMap((part) => (part.type === 'text' && part.text.trim() ? [part.text] : []))
    .join('\n\n');
}
