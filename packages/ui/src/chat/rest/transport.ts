import type { FrogBotSDK } from '@frogbotai/sdk';
import {
  DefaultChatTransport,
  type HttpChatTransportInitOptions,
  type PrepareSendMessagesRequest,
  type UIMessage,
} from 'ai';

import type { ChatRequestState } from '../adapter.js';

export type FrogBotChatTransportOptions<UI_MESSAGE extends UIMessage> = Omit<
  HttpChatTransportInitOptions<UI_MESSAGE>,
  'api' | 'fetch'
> & {
  agentSlug: string;
  sdk: FrogBotSDK;
  onChatId?: (chatId: string) => void;
  onTurnId?: (turnId: string) => void;
};

export function prepareChatRequest<UI_MESSAGE extends UIMessage>(
  request: () => ChatRequestState,
): PrepareSendMessagesRequest<UI_MESSAGE> {
  return ({ messages }) => {
    const { chatId, model, reasoning } = request();
    const sent = chatId === undefined ? messages : messages.slice(-1);

    const unsafe = sent.some((message) =>
      message.parts.some(
        (part) => part.type === 'file' && (part.url.startsWith('data:') || part.providerReference),
      ),
    );

    if (unsafe) throw new Error('Chat attachments require a stable FrogBot file reference');

    return { body: { messages: sent, chatId, model, reasoning } };
  };
}

export class FrogBotChatTransport<
  UI_MESSAGE extends UIMessage = UIMessage,
> extends DefaultChatTransport<UI_MESSAGE> {
  chatId?: string;

  constructor({
    agentSlug,
    sdk,
    onChatId,
    onTurnId,
    ...options
  }: FrogBotChatTransportOptions<UI_MESSAGE>) {
    const configuredHeaders = options.headers;

    super({
      ...options,
      api: `${sdk.baseURL}/agents/${encodeURIComponent(agentSlug)}`,
      headers: async () => {
        const headers = await (typeof configuredHeaders === 'function'
          ? configuredHeaders()
          : configuredHeaders);

        const merged = new Headers(sdk.headers);
        merged.set('Accept', 'text/event-stream');
        new Headers(headers).forEach((value, key) => merged.set(key, value));

        return merged;
      },
      fetch: async (input, init) => {
        const response = await sdk.fetch(input, init);
        const chatId = response.headers.get('X-FrogBot-Chat-Id');

        if (chatId) {
          this.chatId = chatId;
          onChatId?.(chatId);
        }

        const turnId = response.headers.get('X-FrogBot-Turn-Id');

        if (turnId) onTurnId?.(turnId);

        if (response.status === 499) {
          return new Response(new ReadableStream({ start: (controller) => controller.close() }), {
            status: 200,
          });
        }

        return response;
      },
    });
  }

  override reconnectToStream(): Promise<null> {
    return Promise.resolve(null);
  }
}
