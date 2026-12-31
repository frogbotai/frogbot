import type { FrogBotSDK } from '@frogbotai/sdk';
import {
  type ChatTransport,
  DefaultChatTransport,
  generateId,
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
  /** The saved chat to reconnect to; without it, the `useChat` id unless it is a new chat's. */
  reconnectChatId?: () => string | number | undefined;
  /** Called when a reconnect finds no reply in progress, so the caller can reload the messages. */
  onNoReply?: () => void;
  onTurnId?: (turnId: string) => void;
  /**
   * Stops a turn on the server. A send aborted before the server answers ends at once here, and its
   * turn is stopped as soon as the answer names it.
   */
  stopTurn?: (chatId: string, turnId: string) => Promise<void>;
};

export function prepareChatRequest<UI_MESSAGE extends UIMessage>(
  request: () => ChatRequestState,
): PrepareSendMessagesRequest<UI_MESSAGE> {
  return ({ messages }) => ({ body: chatRequestBody(messages, request()) });
}

export function chatRequestBody(
  messages: UIMessage[],
  { chatId, model, reasoning }: ChatRequestState,
) {
  const sent = chatId === undefined ? messages : messages.slice(-1);

  const unsafe = sent.some((message) =>
    message.parts.some(
      (part) => part.type === 'file' && (part.url.startsWith('data:') || part.providerReference),
    ),
  );

  if (unsafe) throw new Error('Chat attachments require a stable FrogBot file reference');

  return { messages: sent, chatId, model, reasoning };
}

const NEW_CHAT_PREFIX = 'new:';

function isAnswer({ headers, status }: Response): boolean {
  return status < 502 || headers.get('Content-Type')?.includes('json') === true;
}

async function sendPastStop({
  signal,
  send,
  stop,
}: {
  signal?: AbortSignal | null;
  send: (signal: AbortSignal) => Promise<Response>;
  stop: (response: Response) => Promise<void>;
}): Promise<Response> {
  signal?.throwIfAborted();

  const request = new AbortController();
  const answer = send(request.signal);

  if (!signal) return answer;

  return new Promise((resolve, reject) => {
    let answered = false;

    signal.addEventListener(
      'abort',
      () => {
        if (answered) {
          request.abort(signal.reason);

          return;
        }

        reject(signal.reason as Error);

        void answer
          .then(stop)
          .catch(() => undefined)
          .finally(() => request.abort());
      },
      { once: true },
    );

    answer.then((response) => {
      answered = true;
      resolve(response);
    }, reject);
  });
}

export class FrogBotChatTransport<
  UI_MESSAGE extends UIMessage = UIMessage,
> extends DefaultChatTransport<UI_MESSAGE> {
  chatId?: string;
  private readonly reconnectChatId?: () => string | number | undefined;
  private readonly onNoReply?: () => void;
  private unanswered?: { send: string; clientNonce: string };

  constructor({
    agentSlug,
    sdk,
    onChatId,
    reconnectChatId,
    onNoReply,
    onTurnId,
    prepareSendMessagesRequest: prepare,
    stopTurn,
    ...options
  }: FrogBotChatTransportOptions<UI_MESSAGE>) {
    const configuredHeaders = options.headers;

    const api = `${sdk.baseURL}/agents/${encodeURIComponent(agentSlug)}`;

    super({
      ...options,
      api,
      prepareSendMessagesRequest:
        prepare &&
        (async (request) => {
          const prepared = await prepare(request);
          const body = prepared.body as { chatId?: string | number };
          const clientNonce = this.nonceFor(request.messages, body.chatId);

          return { ...prepared, body: { ...body, clientNonce } };
        }),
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
        const response =
          init?.method === 'POST' && stopTurn
            ? await sendPastStop({
                signal: init.signal,
                send: (signal) => sdk.fetch(input, { ...init, signal }),
                stop: async ({ headers }) => {
                  const chatId = headers.get('X-FrogBot-Chat-Id');
                  const turnId = headers.get('X-FrogBot-Turn-Id');

                  if (chatId && !this.chatId) {
                    this.chatId = chatId;
                    onChatId?.(chatId);
                  }

                  if (chatId && turnId) await stopTurn(chatId, turnId);
                },
              }).catch((error: unknown) => {
                if (init.signal?.aborted) this.unanswered = undefined;

                throw error;
              })
            : await sdk.fetch(input, init);

        if (init?.method === 'POST' && isAnswer(response)) this.unanswered = undefined;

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

    this.reconnectChatId = reconnectChatId;
    this.onNoReply = onNoReply;
  }

  /** The send's id, kept while no answer to it came, so sending it again never runs it twice. */
  private nonceFor(messages: UI_MESSAGE[], chatId?: string | number): string | undefined {
    const last = messages.at(-1);

    if (last?.role !== 'user') return undefined;

    const send = JSON.stringify([chatId, last.parts]);

    if (this.unanswered?.send !== send) this.unanswered = { send, clientNonce: generateId() };

    return this.unanswered.clientNonce;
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
