import type { FrogBotSDK } from '@frogbotai/sdk';
import {
  type ChatTransport,
  DefaultChatTransport,
  type HttpChatTransportInitOptions,
  type PrepareSendMessagesRequest,
  type UIMessage,
} from 'ai';

export type FrogBotChatTransportOptions<UI_MESSAGE extends UIMessage> = Omit<
  HttpChatTransportInitOptions<UI_MESSAGE>,
  'api' | 'fetch'
> & {
  agentSlug: string;
  sdk: FrogBotSDK;
  onChatId?: (chatId: string) => void;
  /** The saved chat to reconnect to; without it, the `useChat` id unless it is a new chat's. */
  reconnectChatId?: () => string | number | undefined;
  /** Called when a reconnect finds no reply in progress, so the caller can reload the messages. */
  onNoReply?: () => void;
};

type ChatRequestValue<T extends string | number> = T | (() => T | undefined);

type ChatRequestFields = {
  chatId?: ChatRequestValue<string | number>;
  model?: ChatRequestValue<string>;
  reasoning?: ChatRequestValue<string>;
  autoApprove?: () => boolean | undefined;
};

function resolveRequestValue<T extends string | number>(
  value: ChatRequestValue<T> | undefined,
): T | undefined {
  return typeof value === 'function' ? value() : value;
}

export function prepareChatRequest<UI_MESSAGE extends UIMessage>({
  chatId,
  model,
  reasoning,
  autoApprove,
}: ChatRequestFields = {}): PrepareSendMessagesRequest<UI_MESSAGE> {
  return ({ messages }) => {
    const unsafe = messages.some((message) =>
      message.parts.some(
        (part) => part.type === 'file' && (part.url.startsWith('data:') || part.providerReference),
      ),
    );

    if (unsafe) throw new Error('Chat attachments require a stable FrogBot file reference');

    const resolvedChatId = resolveRequestValue(chatId);
    const resolvedModel = resolveRequestValue(model);
    const resolvedReasoning = resolveRequestValue(reasoning);
    const resolvedAutoApprove = resolvedChatId === undefined ? autoApprove?.() : undefined;

    return {
      body: {
        messages,
        ...(resolvedChatId === undefined ? {} : { chatId: resolvedChatId }),
        ...(resolvedModel === undefined ? {} : { model: resolvedModel }),
        ...(resolvedReasoning === undefined ? {} : { reasoning: resolvedReasoning }),
        ...(resolvedAutoApprove ? { autoApprove: true } : {}),
      },
    };
  };
}

const NEW_CHAT_PREFIX = 'new:';

export class FrogBotChatTransport<
  UI_MESSAGE extends UIMessage = UIMessage,
> extends DefaultChatTransport<UI_MESSAGE> {
  chatId?: string;
  private readonly reconnectChatId?: () => string | number | undefined;
  private readonly onNoReply?: () => void;

  constructor({
    agentSlug,
    sdk,
    onChatId,
    reconnectChatId,
    onNoReply,
    ...options
  }: FrogBotChatTransportOptions<UI_MESSAGE>) {
    const capture = { chatId: (_chatId: string) => undefined };
    const configuredHeaders = options.headers;

    const api = `${sdk.baseURL}/agents/${encodeURIComponent(agentSlug)}`;

    super({
      ...options,
      api,
      prepareReconnectToStreamRequest: ({ id, headers, credentials }) => ({
        api: `${api}/chats/${encodeURIComponent(id)}/stream`,
        headers,
        credentials,
      }),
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
        if (chatId) capture.chatId(chatId);

        if (response.status === 499) {
          return new Response(new ReadableStream({ start: (controller) => controller.close() }), {
            status: 200,
          });
        }

        return response;
      },
    });

    capture.chatId = (chatId) => {
      this.chatId = chatId;
      onChatId?.(chatId);
    };

    this.reconnectChatId = reconnectChatId;
    this.onNoReply = onNoReply;
  }

  /** Replays the reply in progress from its first chunk, then follows it live. */
  override async reconnectToStream(
    options: Parameters<ChatTransport<UI_MESSAGE>['reconnectToStream']>[0],
  ) {
    const chatId =
      this.reconnectChatId?.() ??
      (options.chatId.startsWith(NEW_CHAT_PREFIX) ? undefined : options.chatId);

    if (chatId === undefined) return null;

    const stream = await super.reconnectToStream({ ...options, chatId: String(chatId) });

    if (stream === null) this.onNoReply?.();

    return stream;
  }
}
