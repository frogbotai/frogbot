const TEXT_ROLES = new Set(['user', 'assistant']);

/** The searchable text of a stored message: its text parts when a person or agent wrote it, else `''`. */
export function messageText({ role, parts }: { role: unknown; parts: unknown }): string {
  if (typeof role !== 'string' || !TEXT_ROLES.has(role) || !Array.isArray(parts)) return '';

  return parts
    .flatMap((part: unknown) =>
      part !== null &&
      typeof part === 'object' &&
      'type' in part &&
      part.type === 'text' &&
      'text' in part &&
      typeof part.text === 'string'
        ? [part.text]
        : [],
    )
    .join('\n');
}
