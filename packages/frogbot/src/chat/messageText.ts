const TEXT_ROLES = new Set(['user', 'assistant']);

/** The text parts of a stored message when a person or agent wrote it, else none. */
export function messageTextParts({ role, parts }: { role: unknown; parts: unknown }): string[] {
  if (typeof role !== 'string' || !TEXT_ROLES.has(role) || !Array.isArray(parts)) return [];

  return parts.flatMap((part: unknown) =>
    part !== null &&
    typeof part === 'object' &&
    'type' in part &&
    part.type === 'text' &&
    'text' in part &&
    typeof part.text === 'string'
      ? [part.text]
      : [],
  );
}

/** The searchable text of a stored message: its text parts, one per line, or `''`. */
export function messageText(message: { role: unknown; parts: unknown }): string {
  return messageTextParts(message).join('\n');
}
