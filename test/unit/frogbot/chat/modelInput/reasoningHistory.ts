import type { ModelMessage, UIMessage } from 'ai';

import { toAgentModelMessages } from '../../../../../packages/frogbot/src/chat/modelInput/toAgentModelMessages.js';
import type { FrogBotRequest } from '../../../../../packages/frogbot/src/types/request.js';

type UIPart = UIMessage['parts'][number];

export function thought({
  namespace = 'bedrock',
  text = 'Checking 17 × 23.',
  signature = 'sig-1',
  author,
}: { namespace?: string; text?: string; signature?: string; author?: string } = {}): UIPart {
  return {
    type: 'reasoning',
    text,
    state: 'done',
    providerMetadata: {
      [namespace]: { signature },
      ...(author ? { frogbot: { model: author } } : {}),
    },
  };
}

export function said(text: string): UIPart {
  return { type: 'text', text, state: 'done' };
}

export function asked(text: string): UIMessage {
  return { id: `u-${text}`, role: 'user', parts: [said(text)] };
}

export function replied(model: string | undefined, ...parts: UIPart[]): UIMessage {
  return {
    id: `a-${model ?? 'unknown'}`,
    role: 'assistant',
    parts,
    ...(model ? { metadata: { usage: { model, provider: model.split('/', 1)[0] } } } : {}),
  };
}

export function sendTo(
  model: string,
  messages: UIMessage[],
  routers: Record<string, { model: string }> = {},
): Promise<ModelMessage[]> {
  const req = {
    frogbot: { config: { ai: { providers: {}, routers } } },
  } as unknown as FrogBotRequest;

  return toAgentModelMessages({ req, messages, model, tools: {}, onUnavailable: 'throw' });
}

export function reasoningSent(
  messages: ModelMessage[],
): { text: string; providerOptions?: unknown }[] {
  return messages.flatMap((message) =>
    message.role === 'assistant' && Array.isArray(message.content)
      ? message.content.flatMap((part) =>
          part.type === 'reasoning'
            ? [{ text: part.text, providerOptions: part.providerOptions }]
            : [],
        )
      : [],
  );
}

export function textSent(messages: ModelMessage[]): string[] {
  return messages.flatMap((message) =>
    typeof message.content === 'string'
      ? [message.content]
      : message.content.flatMap((part) => (part.type === 'text' ? [part.text] : [])),
  );
}
