import type { UIMessage } from 'ai';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ChatAdapterError } from '../../../../packages/ui/src/chat/adapter';
import { createRestChatAdapter } from '../../../../packages/ui/src/chat/rest/adapter';
import { CHAT_MUTATION_EVENT } from '../../../../packages/ui/src/chat/use-chats';

const apiBase = 'https://frogbot.example/api';

const serverManifest = {
  ai: { transcribe: { model: 'openai/whisper-1', stream: false }, speak: false },
  chat: {
    enabled: true,
    chatsSlug: 'conversations',
    messagesSlug: 'turns',
    assetsSlug: 'uploads',
    artifactsSlug: 'artifacts',
  },
  files: { slug: 'files' },
  agents: [{ slug: 'support', profile: { name: 'Ada', avatar: '/ada.png' } }, { slug: 'sales' }],
};

const agentManifest = {
  defaultAgent: 'support',
  agents: [
    {
      slug: 'sales',
      label: 'Sales',
      source: 'config',
      defaultModel: 'openai/test',
      models: ['openai/test'],
    },
    {
      slug: 'support',
      label: 'Support',
      source: 'collection',
      defaultModel: 'openai/test',
      models: ['openai/test'],
    },
  ],
};

const message: UIMessage = { id: 'user-1', role: 'user', parts: [{ type: 'text', text: 'Hi' }] };

type Route = (body: unknown) => Response | Promise<Response>;

function server(routes: Record<string, Route> = {}) {
  const calls: { method: string; path: string; body: unknown; headers: Headers }[] = [];

  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const url = String(input);
    const path = decodeURIComponent(url.slice(apiBase.length));
    const method = init?.method ?? 'GET';
    const body =
      typeof init?.body === 'string'
        ? (JSON.parse(init.body) as unknown)
        : (init?.body ?? undefined);

    calls.push({ method, path, body, headers: new Headers(init?.headers) });

    const route = routes[`${method} ${path}`];

    if (route) return route(body);

    if (path === '/frogbot') return Response.json(serverManifest);

    if (path === '/agents') return Response.json(agentManifest);

    return Response.json(path.includes('?') ? { docs: [] } : {});
  });

  return { calls, fetch };
}

function adapterFor(routes?: Record<string, Route>, slugs = true) {
  const backend = server(routes);
  const adapter = createRestChatAdapter({
    apiBase,
    fetch: backend.fetch,
    headers: () => ({ Authorization: 'Bearer runtime' }),
    ...(slugs ? { chatsSlug: 'conversations', messagesSlug: 'turns', assetsSlug: 'uploads' } : {}),
  });

  return { ...backend, adapter };
}

function emptyStream() {
  return new Response(new ReadableStream({ start: (controller) => controller.close() }));
}

function sdkError(status: number, body: unknown) {
  return () => Response.json(body, { status });
}

function problem(code: string, detail: string, data?: Record<string, unknown>) {
  return {
    type: `https://docs.frogbot.ai/errors#${code}`,
    code,
    title: detail,
    status: 409,
    detail,
    retryable: false,
    ...(data ? { data } : {}),
    errors: [{ message: detail }],
  };
}

describe('createRestChatAdapter', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('steers via the native send endpoint with the same nonce on retry', async () => {
    const { adapter, calls } = adapterFor({
      'POST /agents/developer?wait=false': () =>
        Response.json({ status: 'queued', delivery: 'steer', chatId: 7 }, { status: 202 }),
    });

    for (let attempt = 0; attempt < 2; attempt++) {
      await adapter.steerMessage!(7, message, {
        agent: 'developer',
        model: 'test',
        reasoning: 'low',
      });
    }

    expect(calls).toHaveLength(2);
    expect(calls[0].body).toEqual({
      chatId: 7,
      messages: [message],
      model: 'test',
      reasoning: 'low',
      delivery: 'steer',
      clientNonce: message.id,
    });
    expect(calls[1].body).toEqual(calls[0].body);
    expect(calls[0].path).toBe('/agents/developer?wait=false');
    expect(calls[0].headers.get('authorization')).toBe('Bearer runtime');
  });

  it('resolves the agent from the chat for legacy two-argument calls', async () => {
    const { adapter, calls } = adapterFor({
      'GET /conversations/7?depth=0': () => Response.json({ id: 7, agent: 'developer' }),
      'POST /agents/developer?wait=false': () => Response.json({ status: 'started', chatId: 7 }),
    });

    await adapter.steerMessage!(7, message);

    expect(calls.map(({ path }) => path)).toEqual([
      '/conversations/7?depth=0',
      '/agents/developer?wait=false',
    ]);
  });

  it('checks steer attachments before sending and propagates server refusals', async () => {
    const { adapter, calls } = adapterFor({
      'POST /agents/developer?wait=false': sdkError(403, { errors: [{ message: 'Forbidden' }] }),
    });

    const context = { agent: 'developer' };
    const file = { type: 'file', mediaType: 'text/plain', url: 'data:text/plain,test' } as const;

    await expect(adapter.steerMessage!(7, { ...message, parts: [file] }, context)).rejects.toThrow(
      'stable FrogBot file reference',
    );
    expect(calls).toHaveLength(0);
    await expect(adapter.steerMessage!(7, message, context)).rejects.toThrow();
  });

  it('merges /frogbot profiles into the /agents list and reads transcription', async () => {
    const { adapter, calls } = adapterFor(undefined, false);

    await expect(adapter.loadManifest({ signal: new AbortController().signal })).resolves.toEqual({
      defaultAgent: 'support',
      files: true,
      agents: [
        agentManifest.agents[0],
        { ...agentManifest.agents[1], profile: { name: 'Ada', avatar: '/ada.png' } },
      ],
      transcribe: true,
      speak: false,
    });

    expect(calls.map(({ path }) => path).sort()).toEqual(['/agents', '/frogbot']);
    expect(calls.every(({ headers }) => headers.get('Authorization') === 'Bearer runtime')).toBe(
      true,
    );
  });

  it('passes pickers: false from /agents', async () => {
    const { adapter } = adapterFor({
      'GET /agents': () => Response.json({ ...agentManifest, pickers: false }),
    });

    await expect(
      adapter.loadManifest({ signal: new AbortController().signal }),
    ).resolves.toMatchObject({ defaultAgent: 'support', pickers: false });
  });

  it('passes on the detail level the person saved', async () => {
    const { adapter } = adapterFor({
      'GET /frogbot': () => Response.json({ ...serverManifest, detail: 'focus' }),
    });

    await expect(
      adapter.loadManifest({ signal: new AbortController().signal }),
    ).resolves.toMatchObject({ detail: 'focus' });
  });

  it('returns null when chat is disabled', async () => {
    const { adapter } = adapterFor({
      'GET /frogbot': () => Response.json({ ...serverManifest, chat: { enabled: false } }),
    });

    await expect(
      adapter.loadManifest({ signal: new AbortController().signal }),
    ).resolves.toBeNull();
  });

  it('fetches /frogbot once across the manifest and slug lookups', async () => {
    const { adapter, calls } = adapterFor(undefined, false);

    await adapter.loadManifest({ signal: new AbortController().signal });
    await adapter.listChats({ page: 1, limit: 20 });
    await adapter.loadMessages('chat-1');
    await adapter.getChat('chat-1');

    expect(calls.filter(({ path }) => path === '/frogbot')).toHaveLength(1);
    expect(calls.map(({ path }) => path.split('?')[0])).toContain('/conversations');
    expect(calls.map(({ path }) => path.split('?')[0])).toContain('/turns');
  });

  it('reads /frogbot again for each manifest load, sharing one already in flight', async () => {
    const { adapter, calls } = adapterFor(undefined, false);
    const signal = new AbortController().signal;
    const frogbot = () => calls.filter(({ path }) => path === '/frogbot');

    await Promise.all([adapter.getChat('chat-1'), adapter.loadManifest({ signal })]);

    expect(frogbot()).toHaveLength(1);

    await adapter.loadManifest({ signal });
    await adapter.getChat('chat-1');

    expect(frogbot()).toHaveLength(2);
  });

  it('never fetches /frogbot when the slugs are passed', async () => {
    const { adapter, calls } = adapterFor();

    await adapter.listChats({ page: 1, limit: 20 });
    await adapter.loadMessages('chat-1');
    await adapter.deleteChat?.('chat-1');

    expect(calls.some(({ path }) => path === '/frogbot')).toBe(false);
  });

  it('retries /frogbot after a failed fetch', async () => {
    let fail = true;
    const { adapter, calls } = adapterFor(
      {
        'GET /frogbot': () => {
          if (!fail) return Response.json(serverManifest);

          fail = false;

          return Response.json({ errors: [{ message: 'down' }] }, { status: 503 });
        },
      },
      false,
    );

    await expect(adapter.listChats({ page: 1, limit: 20 })).rejects.toThrow('down');

    await adapter.listChats({ page: 1, limit: 20 });

    expect(calls.filter(({ path }) => path === '/frogbot')).toHaveLength(2);
  });

  it('sends each request with the method, path, query and body the server expects', async () => {
    const { adapter, calls } = adapterFor({
      'POST /frogbot/chat/branch': () => Response.json({ chatId: 'branched' }),
      'POST /frogbot/chat/compact': () => Response.json({ message: { id: 'compaction-1' } }),
      'POST /frogbot/chat/suggest-title': () => Response.json({ suggestion: 'Night frogs' }),
      'GET /agents/support agent/chats/chat 1/pending': () => Response.json({ state: 'awaiting' }),
      'GET /turns?depth=0&limit=0&sort=createdAt,id&where[chat][equals]=chat+1': () =>
        Response.json({
          docs: [
            {
              id: 1,
              role: 'assistant',
              parts: [{ type: 'text', text: 'sent' }],
              summaries: { 'call-1+2': 'Read 2 pages' },
            },
            { id: 2, role: 'user', status: 'queued', parts: [{ type: 'text', text: 'later' }] },
          ],
        }),
    });

    await adapter.listChats({ agent: 'support', page: 2, limit: 10 });
    await adapter.getChat('chat 1');

    await expect(adapter.loadMessages('chat 1')).resolves.toEqual({
      messages: [{ id: '1', role: 'assistant', parts: [{ type: 'text', text: 'sent' }] }],
      queued: [{ id: '2', role: 'user', parts: [{ type: 'text', text: 'later' }] }],
      summaries: { 'call-1+2': 'Read 2 pages' },
    });

    await adapter.renameChat?.('chat 1', 'New');
    await adapter.updateChatAgent?.('chat 1', 'sales');

    await expect(adapter.branchChat?.('chat 1', 'message-1')).resolves.toBe('branched');
    await expect(adapter.compactChat?.('chat 1')).resolves.toBeUndefined();
    await expect(adapter.suggestChatTitle?.('chat 1')).resolves.toBe('Night frogs');
    await expect(adapter.loadTurnState?.('support agent', 'chat 1')).resolves.toBe('awaiting');

    expect(calls.map(({ method, path, body }) => [method, path, body])).toEqual([
      [
        'GET',
        '/conversations?depth=0&sort=-lastMessageAt&page=2&limit=10&where[and][0][kind][not_equals]=consult&where[and][1][kind][not_equals]=thread&where[agent][equals]=support',
        undefined,
      ],
      ['GET', '/conversations/chat 1?depth=0', undefined],
      ['GET', '/turns?depth=0&limit=0&sort=createdAt,id&where[chat][equals]=chat+1', undefined],
      ['PATCH', '/conversations/chat 1', { title: 'New' }],
      ['PATCH', '/conversations/chat 1', { agent: 'sales' }],
      ['POST', '/frogbot/chat/branch', { chatId: 'chat 1', messageId: 'message-1' }],
      ['POST', '/frogbot/chat/compact', { chatId: 'chat 1' }],
      ['POST', '/frogbot/chat/suggest-title', { chatId: 'chat 1' }],
      ['GET', '/agents/support agent/chats/chat 1/pending', undefined],
    ]);
  });

  it('deletes a chat with one DELETE to the chat', async () => {
    const { adapter, calls } = adapterFor({
      'DELETE /conversations/chat-1': () => new Response(null, { status: 204 }),
    });

    await adapter.deleteChat?.('chat-1');

    expect(calls.map(({ method, path }) => `${method} ${path}`)).toEqual([
      'DELETE /conversations/chat-1',
    ]);
  });

  it('settles a dismissed tool call and recovers a settlement from a 409', async () => {
    const part = { type: 'tool-ask', toolCallId: 'call-1', state: 'output-available' };
    const settle = 'POST /agents/support/chats/chat-1/settle';

    const settled = adapterFor({
      [settle]: () => Response.json({ settlement: { status: 'settled', allSettled: true, part } }),
    });

    await expect(settled.adapter.dismissToolCall?.('support', 'chat-1', 'call-1')).resolves.toEqual(
      { status: 'settled', allSettled: true, part },
    );
    expect(settled.calls[0]?.body).toEqual({ toolCallId: 'call-1', dismissed: true });

    const raced = adapterFor({
      [settle]: sdkError(
        409,
        problem('turn.already-settled', 'This call has already been answered.', {
          settlement: { status: 'already-settled', allSettled: true, part },
        }),
      ),
    });

    await expect(raced.adapter.dismissToolCall?.('support', 'chat-1', 'call-1')).resolves.toEqual({
      status: 'already-settled',
      allSettled: true,
      part,
    });
  });

  it('answers an approval through settle', async () => {
    const part = { type: 'tool-close', toolCallId: 'call-1', state: 'output-denied' };
    const { adapter, calls } = adapterFor({
      'POST /agents/support/chats/chat-1/settle': () =>
        Response.json({ settlement: { status: 'settled', allSettled: true, part } }),
    });

    await expect(
      adapter.answerApproval?.('support', 'chat-1', 'call-1', { approved: false }),
    ).resolves.toEqual({ status: 'settled', allSettled: true, part });

    await adapter.answerApproval?.('support', 'chat-1', 'call-1', {
      approved: false,
      reason: 'No',
    });

    expect(calls.map(({ method, path, body }) => [method, path, body])).toEqual([
      ['POST', '/agents/support/chats/chat-1/settle', { toolCallId: 'call-1', approved: false }],
      [
        'POST',
        '/agents/support/chats/chat-1/settle',
        { toolCallId: 'call-1', approved: false, reason: 'No' },
      ],
    ]);
  });

  it('throws a conflict for a 409 without a settlement', async () => {
    const { adapter } = adapterFor({
      'POST /agents/support/chats/chat-1/settle': sdkError(
        409,
        problem('turn.not-awaiting', 'Not awaiting'),
      ),
    });

    const error = await adapter
      .dismissToolCall?.('support', 'chat-1', 'call-1')
      .catch((value) => value);

    expect(error).toBeInstanceOf(ChatAdapterError);
    expect(error).toMatchObject({ code: 'conflict', message: 'Not awaiting' });
  });

  it('uploads an attachment and returns its reference', async () => {
    const { adapter, calls } = adapterFor({
      'POST /uploads': () =>
        Response.json({
          doc: { id: 'asset-1', filename: 'a.txt', mimeType: 'text/plain', text: 'A' },
        }),
    });

    await expect(adapter.uploadAttachment?.(new File(['A'], 'a.txt'))).resolves.toEqual({
      id: 'asset-1',
      mediaType: 'text/plain',
      text: 'A',
    });
    expect(calls[0]?.body).toBeInstanceOf(FormData);
  });

  it.each([
    [
      'file-unreadable',
      sdkError(400, {
        errors: [{ message: 'Invalid file', data: { errors: [{ path: 'file', message: 'bad' }] } }],
      }),
    ],
    ['file-too-large', sdkError(413, { errors: [{ message: 'Too large' }] })],
  ])('maps a refused upload to %s', async (code, route) => {
    const { adapter } = adapterFor({ 'POST /uploads': route });
    const error = await adapter
      .uploadAttachment?.(new File(['A'], 'a.txt'))
      .catch((value) => value);

    expect(error).toBeInstanceOf(ChatAdapterError);
    expect((error as ChatAdapterError).code).toBe(code);
  });

  it('keeps other upload failures as they are', async () => {
    const { adapter } = adapterFor({
      'POST /uploads': sdkError(400, { errors: [{ message: 'Bad request' }] }),
    });

    const error = await adapter
      .uploadAttachment?.(new File(['A'], 'a.txt'))
      .catch((value) => value);

    expect(error).not.toBeInstanceOf(ChatAdapterError);
    expect((error as Error).message).toBe('Bad request');
  });

  it('reads an artifact, saves an edit on its revision, and returns a conflict with the latest', async () => {
    const stored = {
      id: 'a1',
      kind: 'document',
      title: 'Plan',
      content: '# Plan',
      revision: 2,
      updatedBy: 'agent',
    };

    let refuse = false;

    const { adapter, calls } = adapterFor({
      'GET /artifacts/a1?depth=0': () => Response.json(stored),
      'PATCH /artifacts/a1?depth=0': (body) =>
        refuse
          ? Response.json(
              problem('artifact.version-conflict', 'The artifact changed since it was read.', {
                code: 'version_conflict',
                currentRevision: 3,
                updatedBy: 'agent',
                latestContent: '# Newer',
              }),
              { status: 409 },
            )
          : Response.json({
              doc: { ...stored, ...(body as object), revision: 3, updatedBy: 'person' },
            }),
    });

    await expect(
      adapter.readArtifact?.('a1', { signal: new AbortController().signal }),
    ).resolves.toEqual(stored);

    await expect(adapter.saveArtifact?.('a1', { content: '# Mine', revision: 2 })).resolves.toEqual(
      {
        saved: { ...stored, content: '# Mine', revision: 3, updatedBy: 'person' },
      },
    );

    expect(calls.at(-1)?.body).toEqual({ content: '# Mine', revision: 2 });

    refuse = true;

    await expect(
      adapter.saveArtifact?.('a1', { content: '# Mine again', revision: 3 }),
    ).resolves.toEqual({
      conflict: {
        code: 'version_conflict',
        currentRevision: 3,
        updatedBy: 'agent',
        latestContent: '# Newer',
      },
    });
  });

  it('reads stored text, or the stored bytes', async () => {
    const { adapter, calls } = adapterFor({
      'GET /uploads/text-1?depth=0': () =>
        Response.json({ filename: 'a.txt', mimeType: 'text/plain', text: 'stored' }),
      'GET /uploads/image-1?depth=0': () =>
        Response.json({ filename: 'chart one.png', mimeType: 'image/png', filesize: 5 }),
      'GET /uploads/file/chart one.png': () => new Response('bytes'),
    });

    const signal = new AbortController().signal;

    await expect(adapter.readAttachment?.('text-1', { signal })).resolves.toEqual({
      filename: 'a.txt',
      mediaType: 'text/plain',
      text: 'stored',
    });

    const image = await adapter.readAttachment?.('image-1', { signal });

    expect(image).toMatchObject({ filename: 'chart one.png', mediaType: 'image/png', filesize: 5 });
    expect(image && 'blob' in image ? await image.blob.text() : undefined).toBe('bytes');
    expect(calls.map(({ path }) => path)).toEqual([
      '/uploads/text-1?depth=0',
      '/uploads/image-1?depth=0',
      '/uploads/file/chart one.png',
    ]);
  });

  it("reads an Office file's bytes, not its extracted text, when asked for the blob", async () => {
    const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
    const { adapter, calls } = adapterFor({
      'GET /uploads/deck-1?depth=0': () =>
        Response.json({
          filename: 'deck.pptx',
          mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          filesize: zip.length,
          text: '## Slide 1\nHello',
        }),
      'GET /uploads/file/deck.pptx': () => new Response(zip),
    });

    const signal = new AbortController().signal;

    await expect(adapter.readAttachment?.('deck-1', { signal })).resolves.toMatchObject({
      text: '## Slide 1\nHello',
    });

    const stored = await adapter.readAttachment?.('deck-1', { as: 'blob', signal });
    const bytes = stored && 'blob' in stored ? await stored.blob.arrayBuffer() : undefined;

    expect(stored).toMatchObject({ filename: 'deck.pptx', filesize: zip.length });
    expect(bytes ? new Uint8Array(bytes) : undefined).toEqual(zip);
    expect(calls.map(({ path }) => path)).toEqual([
      '/uploads/deck-1?depth=0',
      '/uploads/deck-1?depth=0',
      '/uploads/file/deck.pptx',
    ]);
  });

  it('transcribes with the model from /frogbot', async () => {
    const { adapter, calls } = adapterFor({
      'POST /v1/audio/transcriptions': () => Response.json({ text: 'hello' }),
    });

    await expect(adapter.transcribe?.(new File(['voice'], 'voice.webm'))).resolves.toBe('hello');
    expect((calls.at(-1)?.body as FormData).get('model')).toBe('openai/whisper-1');
  });

  describe('read aloud', () => {
    const speakingManifest = () =>
      Response.json({
        ...serverManifest,
        ai: { ...serverManifest.ai, speak: { model: 'openai/tts-1', voice: 'nova' } },
      });

    it('reports speak from /frogbot', async () => {
      const { adapter } = adapterFor({ 'GET /frogbot': speakingManifest });

      await expect(
        adapter.loadManifest({ signal: new AbortController().signal }),
      ).resolves.toMatchObject({ speak: true });
    });

    it('posts the model, text and voice to /v1/audio/speech and returns the audio', async () => {
      const backend = adapterFor({
        'GET /frogbot': speakingManifest,
        'POST /v1/audio/speech': () => new Response('audio bytes'),
      });

      const { adapter, calls } = backend;
      const controller = new AbortController();

      const audio = await adapter.speak?.('Hello', { signal: controller.signal });

      expect(audio).toBeInstanceOf(Blob);
      expect(await audio?.text()).toBe('audio bytes');
      expect(calls.at(-1)).toMatchObject({
        method: 'POST',
        path: '/v1/audio/speech',
        body: { model: 'openai/tts-1', input: 'Hello', voice: 'nova' },
      });
      expect(backend.fetch.mock.calls.at(-1)?.[1]?.signal).toBe(controller.signal);
    });

    it('refuses to speak when /frogbot has no speech model', async () => {
      const { adapter } = adapterFor();

      await expect(
        adapter.speak?.('Hello', { signal: new AbortController().signal }),
      ).rejects.toThrow('Read aloud is not available');
    });
  });

  describe('transport', () => {
    function transportFor(response: () => Response, request = {}) {
      const backend = adapterFor({ 'POST /agents/support': response });
      const onChatId = vi.fn();
      const transport = backend.adapter.createTransport({
        agent: 'support',
        request: () => request,
        onChatId,
      });

      const send = (messages = [message]) =>
        transport.sendMessages({
          trigger: 'submit-message',
          chatId: 'chat',
          messageId: undefined,
          messages,
          abortSignal: undefined,
        });

      return { ...backend, onChatId, send, transport };
    }

    it('posts the turn with the chat id, model and reasoning read at send time', async () => {
      const { calls, send } = transportFor(emptyStream, {
        chatId: 'chat-1',
        model: 'openai/test',
        reasoning: 'high',
      });

      await send();

      expect(calls[0]).toMatchObject({
        method: 'POST',
        path: '/agents/support',
        body: { messages: [message], chatId: 'chat-1', model: 'openai/test', reasoning: 'high' },
      });
      expect(calls[0]?.headers.get('Authorization')).toBe('Bearer runtime');
    });

    it('reports the chat id on every response that carries it, without emitting a mutation', async () => {
      const mutated = vi.fn();

      window.addEventListener(CHAT_MUTATION_EVENT, mutated);

      const { onChatId, send } = transportFor(
        () =>
          new Response(new ReadableStream({ start: (controller) => controller.close() }), {
            headers: { 'X-FrogBot-Chat-Id': 'chat-9' },
          }),
      );

      await send();
      await send();

      expect(onChatId.mock.calls).toEqual([['chat-9'], ['chat-9']]);
      expect(mutated).not.toHaveBeenCalled();

      window.removeEventListener(CHAT_MUTATION_EVENT, mutated);
    });

    it('treats a 499 as an empty stream', async () => {
      const { send } = transportFor(() => new Response(null, { status: 499 }));
      const stream = await send();

      expect((await stream.getReader().read()).done).toBe(true);
    });

    describe('reconnect', () => {
      function reconnectFor(response: () => Response, chatId?: string) {
        const backend = adapterFor({ 'GET /agents/support/chats/chat-1/stream': response });
        const onNoReply = vi.fn();
        const transport = backend.adapter.createTransport({
          agent: 'support',
          request: () => (chatId ? { chatId } : {}),
          onChatId: vi.fn(),
          onNoReply,
        });

        const reconnect = (id = 'chat-1') =>
          transport.reconnectToStream({ chatId: id, metadata: undefined });

        return { ...backend, onNoReply, reconnect };
      }

      it("replays the chat's reply in progress from its stream endpoint", async () => {
        const { calls, reconnect, onNoReply } = reconnectFor(
          () =>
            new Response('data: {"type":"start","messageId":"reply-1"}\n\n', {
              headers: { 'Content-Type': 'text/event-stream' },
            }),
        );

        const stream = await reconnect();
        const first = await stream!.getReader().read();

        expect(first.value).toEqual({ type: 'start', messageId: 'reply-1' });
        expect(calls[0]).toMatchObject({
          method: 'GET',
          path: '/agents/support/chats/chat-1/stream',
        });
        expect(calls[0]?.headers.get('Accept')).toBe('text/event-stream');
        expect(onNoReply).not.toHaveBeenCalled();
      });

      it('reconnects to the saved chat the request names, not a new chat id', async () => {
        const { calls, reconnect } = reconnectFor(
          () => new Response(null, { status: 204 }),
          'chat-1',
        );

        await reconnect('new:support');

        expect(calls.map(({ path }) => path)).toEqual(['/agents/support/chats/chat-1/stream']);
      });

      it('answers null and reports no reply on 204', async () => {
        const { reconnect, onNoReply } = reconnectFor(() => new Response(null, { status: 204 }));

        expect(await reconnect()).toBeNull();
        expect(onNoReply).toHaveBeenCalledOnce();
      });

      it('does not reconnect a chat that is not saved yet', async () => {
        const { calls, reconnect } = reconnectFor(() => new Response(null, { status: 204 }));

        expect(await reconnect('new:support')).toBeNull();
        expect(calls).toHaveLength(0);
      });
    });

    it('refuses inline file data', async () => {
      const { calls, send } = transportFor(emptyStream);

      await expect(
        send([
          {
            id: 'user-1',
            role: 'user',
            parts: [{ type: 'file', mediaType: 'text/plain', url: 'data:text/plain,hi' }],
          },
        ]),
      ).rejects.toThrow('Chat attachments require a stable FrogBot file reference');
      expect(calls).toHaveLength(0);
    });
  });
});
