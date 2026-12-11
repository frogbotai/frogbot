import type { FrogBotSDK } from '@frogbotai/sdk';
import {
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
};

type ChatRequestValue<T extends string | number> = T | (() => T | undefined);

type ChatRequestFields = {
  chatId?: ChatRequestValue<string | number>;
  model?: ChatRequestValue<string>;
  reasoning?: ChatRequestValue<string>;
  autoApprove?: () => boolean | undefined;
  mode?: ChatRequestValue<string>;
  approvalScopes?: () => Readonly<Record<string, 'once' | 'chat'>> | undefined;
};

function resolveRequestValue<T extends string | number>(
  value: ChatRequestValue<T> | undefined,
): T | undefined {
  return typeof value === 'function' ? value() : value;
}

function answeredScopes(
  messages: readonly UIMessage[],
  scopes: Readonly<Record<string, 'once' | 'chat'>> | undefined,
): Record<string, 'once' | 'chat'> | undefined {
  if (!scopes) return undefined;

  const answered = messages.flatMap((message) =>
    message.parts.flatMap((part) => {
      const call = part as { state?: unknown; toolCallId?: unknown };
      const scope = typeof call.toolCallId === 'string' ? scopes[call.toolCallId] : undefined;

      return call.state === 'approval-responded' && scope
        ? [[call.toolCallId as string, scope] as const]
        : [];
    }),
  );

  return answered.length > 0 ? Object.fromEntries(answered) : undefined;
}

export function prepareChatRequest<UI_MESSAGE extends UIMessage>({
  chatId,
  model,
  reasoning,
  autoApprove,
  mode,
  approvalScopes,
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
    const resolvedMode = resolveRequestValue(mode);
    const scopes = answeredScopes(messages, approvalScopes?.());

    return {
      body: {
        messages,
        ...(resolvedChatId === undefined ? {} : { chatId: resolvedChatId }),
        ...(resolvedModel === undefined ? {} : { model: resolvedModel }),
        ...(resolvedReasoning === undefined ? {} : { reasoning: resolvedReasoning }),
        ...(resolvedAutoApprove ? { autoApprove: true } : {}),
        ...(resolvedMode === undefined ? {} : { mode: resolvedMode }),
        ...(scopes ? { approvalScopes: scopes } : {}),
      },
    };
  };
}

export class FrogBotChatTransport<
  UI_MESSAGE extends UIMessage = UIMessage,
> extends DefaultChatTransport<UI_MESSAGE> {
  chatId?: string;

  constructor({ agentSlug, sdk, onChatId, ...options }: FrogBotChatTransportOptions<UI_MESSAGE>) {
    const capture = { chatId: (_chatId: string) => undefined };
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
  }

  override reconnectToStream(): Promise<null> {
    return Promise.resolve(null);
  }
}
