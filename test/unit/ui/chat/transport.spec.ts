import { Chat } from '@ai-sdk/react';
import { createFrogBotSDK } from '@frogbotai/sdk';
import type { UIMessage } from 'ai';
import { describe, expect, it, vi } from 'vitest';

import {
  FrogBotChatTransport,
  prepareChatRequest,
} from '../../../../packages/ui/src/chat/rest/transport';

const message = {
  id: 'user-1',
  role: 'user' as const,
  parts: [{ type: 'text' as const, text: 'Hello' }],
};

const sdk = (fetch: typeof globalThis.fetch = globalThis.fetch) =>
  createFrogBotSDK({ baseURL: '/api', fetch });

type SendOptions = Parameters<FrogBotChatTransport['sendMessages']>[0];

function sendOptions(overrides: Partial<SendOptions> = {}): SendOptions {
  return {
    abortSignal: undefined,
    chatId: 'chat',
    messageId: undefined,
    messages: [],
    trigger: 'submit-message',
    ...overrides,
  };
}

async function captureBody(
  request: ReturnType<Parameters<typeof prepareChatRequest>[0]> = {},
  messages: UIMessage[] = [message],
) {
  const fetch = vi.fn<typeof globalThis.fetch>(() =>
    Promise.resolve(
      new Response(new ReadableStream({ start: (controller) => controller.close() })),
    ),
  );

  const transport = new FrogBotChatTransport({
    agentSlug: 'agent',
    sdk: sdk(fetch),
    prepareSendMessagesRequest: prepareChatRequest(() => request),
    body: { unsupported: true },
  });

  await transport.sendMessages(sendOptions({ messageId: message.id, messages }));

  return JSON.parse(fetch.mock.calls[0][1]?.body as string);
}

describe('FrogBotChatTransport', () => {
  it('sends every message of a chat without an id, because the server stores them all', async () => {
    const first = { ...message, id: 'user-0' };

    expect(await captureBody({}, [first, message])).toEqual({ messages: [first, message] });
  });

  describe('a saved chat of 401 messages', () => {
    const question = { type: 'tool-ask', toolCallId: 'call-1', input: {} } as const;
    const reply = (part: object) =>
      ({ id: 'reply', role: 'assistant', parts: [part] }) as UIMessage;

    const history: UIMessage[] = Array.from({ length: 400 }, (_, index) => ({
      id: `message-${index}`,
      role: index % 2 === 0 ? 'user' : 'assistant',
      parts: [{ type: 'text', text: 'x'.repeat(2_000) }],
    }));

    async function sentBy(
      last: UIMessage,
      send: (chat: Chat<UIMessage>) => PromiseLike<void> | void,
    ) {
      const fetch = vi.fn<typeof globalThis.fetch>(() =>
        Promise.resolve(new Response('data: {"type":"finish"}\n\n')),
      );

      const chat = new Chat<UIMessage>({
        messages: [...history, last],
        transport: new FrogBotChatTransport({
          agentSlug: 'agent',
          sdk: sdk(fetch),
          prepareSendMessagesRequest: prepareChatRequest(() => ({ chatId: 'chat-1' })),
        }),
        sendAutomaticallyWhen: () => fetch.mock.calls.length === 0,
      });

      await send(chat);
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());

      return JSON.parse(fetch.mock.calls[0][1]?.body as string) as { messages: UIMessage[] };
    }

    it.each<{
      name: string;
      last: UIMessage;
      send: (chat: Chat<UIMessage>) => PromiseLike<void> | void;
      expected: object;
    }>([
      {
        name: 'a new message',
        last: reply({ type: 'text', text: 'Done' }),
        send: (chat) => chat.sendMessage({ parts: message.parts }),
        expected: { role: 'user', parts: message.parts },
      },
      {
        name: 'a tool answer',
        last: reply({ ...question, state: 'input-available' }),
        send: (chat) => chat.addToolOutput({ tool: 'ask', toolCallId: 'call-1', output: 'Blue' }),
        expected: { id: 'reply', parts: [{ state: 'output-available', output: 'Blue' }] },
      },
      {
        name: 'an approval',
        last: reply({ ...question, state: 'approval-requested', approval: { id: 'approval-1' } }),
        send: (chat) => chat.addToolApprovalResponse({ id: 'approval-1', approved: true }),
        expected: {
          id: 'reply',
          parts: [{ state: 'approval-responded', approval: { approved: true } }],
        },
      },
      {
        name: 'an edited message',
        last: reply({ type: 'text', text: 'Done' }),
        send: (chat) => chat.sendMessage({ messageId: 'message-200', parts: message.parts }),
        expected: { id: 'message-200', role: 'user', parts: message.parts },
      },
      {
        name: 'a regenerated reply',
        last: reply({ type: 'text', text: 'Done' }),
        send: (chat) => chat.regenerate({ messageId: 'message-201' }),
        expected: { id: 'message-200', role: 'user' },
      },
    ])('uploads only $name', async ({ last, send, expected }) => {
      const body = await sentBy(last, send);

      expect(body.messages).toHaveLength(1);
      expect(body).toMatchObject({ chatId: 'chat-1', messages: [expected] });
    });
  });

  it('sends the next message of a saved chat whose earlier reply holds a generated image', async () => {
    const image: UIMessage = {
      id: 'reply',
      role: 'assistant',
      parts: [{ type: 'file', mediaType: 'image/png', url: 'data:image/png;base64,iVBORw0KGgo=' }],
    };

    expect(await captureBody({ chatId: 'chat-1' }, [image, message])).toEqual({
      messages: [message],
      chatId: 'chat-1',
    });
  });

  it('omits reasoning when the Default level is selected', async () => {
    const body = await captureBody({ model: 'openai/gpt-5.5', reasoning: undefined });

    expect(body).toEqual({ messages: [message], model: 'openai/gpt-5.5' });
  });

  it('resolves a lazy chat id at send time', async () => {
    let chatId: string | undefined;
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(
        new Response(new ReadableStream({ start: (controller) => controller.close() })),
      ),
    );

    const transport = new FrogBotChatTransport({
      agentSlug: 'agent',
      sdk: sdk(fetch),
      prepareSendMessagesRequest: prepareChatRequest(() => ({ chatId, model: 'zen/big-pickle' })),
    });

    const send = () =>
      transport.sendMessages(sendOptions({ messageId: message.id, messages: [message] }));

    await send();
    chatId = 'chat-1';
    await send();

    expect(JSON.parse(fetch.mock.calls[0][1]?.body as string)).toEqual({
      messages: [message],
      model: 'zen/big-pickle',
    });
    expect(JSON.parse(fetch.mock.calls[1][1]?.body as string)).toEqual({
      messages: [message],
      chatId: 'chat-1',
      model: 'zen/big-pickle',
    });
  });

  it('targets the agent endpoint and captures the chat id without emitting a mutation', async () => {
    const onChatId = vi.fn();
    const dispatchEvent = vi.fn();
    vi.stubGlobal('window', { dispatchEvent });
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(
        new Response('data: {"type":"finish"}\n\n', {
          headers: { 'Content-Type': 'text/event-stream', 'X-FrogBot-Chat-Id': 'chat-1' },
        }),
      ),
    );

    const transport = new FrogBotChatTransport({
      agentSlug: 'support agent',
      sdk: sdk(fetch),
      onChatId,
    });

    await transport.sendMessages(sendOptions()).then((stream) => stream.cancel());

    expect(fetch).toHaveBeenCalledWith(
      '/api/agents/support%20agent',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(transport.chatId).toBe('chat-1');
    expect(onChatId).toHaveBeenCalledWith('chat-1');
    expect(dispatchEvent).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });

  it('requests the event stream response by default', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(
        new Response('data: {"type":"finish"}\n\n', {
          headers: { 'Content-Type': 'text/event-stream' },
        }),
      ),
    );

    const transport = new FrogBotChatTransport({ agentSlug: 'agent', sdk: sdk(fetch) });
    await transport.sendMessages(sendOptions()).then((stream) => stream.cancel());

    expect(new Headers(fetch.mock.calls[0][1]?.headers).get('accept')).toBe('text/event-stream');
  });

  it('preserves caller header overrides', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(
        new Response(new ReadableStream({ start: (controller) => controller.close() })),
      ),
    );

    const transport = new FrogBotChatTransport({
      agentSlug: 'agent',
      sdk: sdk(fetch),
      headers: { Accept: 'application/json' },
    });

    await transport.sendMessages(sendOptions());

    expect(new Headers(fetch.mock.calls[0][1]?.headers).get('accept')).toBe('application/json');
  });

  it('sends the SDK headers with every agent request', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(
        new Response(new ReadableStream({ start: (controller) => controller.close() })),
      ),
    );

    const transport = new FrogBotChatTransport({
      agentSlug: 'agent',
      sdk: createFrogBotSDK({
        baseURL: '/api',
        fetch,
        headers: { authorization: 'Bearer token' },
      }),
    });

    await transport.sendMessages(sendOptions());

    expect(new Headers(fetch.mock.calls[0][1]?.headers).get('authorization')).toBe('Bearer token');
  });

  it('treats a bodyless 499 as a clean empty stream', async () => {
    const transport = new FrogBotChatTransport({
      agentSlug: 'agent',
      sdk: sdk(() => Promise.resolve(new Response(null, { status: 499 }))),
    });

    const stream = await transport.sendMessages(sendOptions());

    expect((await stream.getReader().read()).done).toBe(true);
  });

  it('does not reconnect', async () => {
    expect(
      await new FrogBotChatTransport({ agentSlug: 'agent', sdk: sdk() }).reconnectToStream(),
    ).toBeNull();
  });

  it('cancels the response, and stops no turn, when aborted after the answer', async () => {
    const reading = new AbortController();
    const signals: Array<AbortSignal | null | undefined> = [];
    const stopTurn = vi.fn(() => Promise.resolve());

    const transport = new FrogBotChatTransport({
      agentSlug: 'agent',
      sdk: sdk((_input, init) => {
        signals.push(init?.signal);

        return Promise.resolve(new Response(new ReadableStream()));
      }),
      stopTurn,
    });

    await transport.sendMessages(sendOptions({ abortSignal: reading.signal }));

    expect(signals[0]?.aborted).toBe(false);

    reading.abort();

    expect(signals[0]?.aborted).toBe(true);
    expect(stopTurn).not.toHaveBeenCalled();
  });
});
