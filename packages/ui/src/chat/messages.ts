import type { UIMessage } from 'ai';

export type MessageDocument = {
  id: string | number;
  role: UIMessage['role'];
  parts: UIMessage['parts'];
  metadata?: unknown;
  status?: 'active' | 'queued' | null;
  createdAt?: string;
  /** The message's run summaries by run key, computed on read in the reader's language. */
  summaries?: Record<string, string> | null;
};

/** Every run summary of `messages`, by run key. */
export function messageSummaries(messages: readonly Pick<MessageDocument, 'summaries'>[]) {
  return Object.assign({}, ...messages.map(({ summaries }) => summaries ?? {})) as Record<
    string,
    string
  >;
}

/** A message's text parts, a blank line between them. */
export function messageText(message: UIMessage) {
  return message.parts
    .filter(
      (part): part is Extract<(typeof message.parts)[number], { type: 'text' }> =>
        part.type === 'text',
    )
    .map((part) => part.text)
    .join('\n\n');
}

function withCreatedAt(message: MessageDocument): unknown {
  if (!message.createdAt) return message.metadata;

  return typeof message.metadata === 'object' && message.metadata !== null
    ? { ...message.metadata, createdAt: message.createdAt }
    : { createdAt: message.createdAt };
}

export function messageDocumentToUIMessage(message: MessageDocument): UIMessage {
  const metadata = withCreatedAt(message);

  return {
    id: String(message.id),
    role: message.role,
    parts: message.parts,
    ...(metadata == null ? {} : { metadata }),
  };
}

export function uiMessageToDocument(
  message: UIMessage,
  chat: string | number,
): MessageDocument & { chat: string | number } {
  return {
    id: String(message.id),
    chat,
    role: message.role,
    parts: message.parts,
    ...(message.metadata == null ? {} : { metadata: message.metadata }),
  };
}
