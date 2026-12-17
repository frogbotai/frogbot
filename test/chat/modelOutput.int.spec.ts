import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { CHAT_ASSETS_SLUG } from '../../packages/frogbot/src/chat/collections/assets.js';
import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import type { StubChatModel, StubChatRequest } from '../__helpers/shared/StubChatModel';
import { startStubChatModel } from '../__helpers/shared/StubChatModel';
import { messagesSlug, modelPort, turnsSlug, usersSlug, viewerAgentSlug } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

const PNG_URL = `data:image/png;base64,${PNG.toString('base64')}`;

type Sent = StubChatRequest['messages'][number];

describe('a tool shows the model a saved file with modelOutput', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;
  let token: string;
  let sequence = 0;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname, 'chat-model-output');
  });

  beforeEach(async () => {
    for (const collection of [turnsSlug, messagesSlug] as const) {
      await booted.frogbot.delete({ collection, where: {}, overrideAccess: true });
    }

    await clearAndSeed(booted.frogbot, 'empty');

    const email = `viewer-${++sequence}@frogbot.local`;
    const password = 'frogbot-int-password';

    await booted.frogbot.create({
      collection: usersSlug,
      data: { email, password },
      overrideAccess: true,
    });

    const login = await fetch(`${booted.baseUrl}/api/${usersSlug}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });

    token = ((await login.json()) as { token: string }).token;
  });

  afterEach(() => model.reset());

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
    await fs.rm(path.resolve('files', CHAT_ASSETS_SLUG), { recursive: true, force: true });
  });

  async function upload(): Promise<string> {
    const body = new FormData();

    body.set('_payload', '{}');
    body.set('file', new Blob([new Uint8Array(PNG)], { type: 'image/png' }), 'frame.png');

    const response = await fetch(`${booted.baseUrl}/api/${CHAT_ASSETS_SLUG}`, {
      method: 'POST',
      headers: { authorization: `JWT ${token}` },
      body,
    });

    return `asset:${((await response.json()) as { doc: { id: string | number } }).doc.id}`;
  }

  async function post(body: Record<string, unknown>) {
    const response = await fetch(`${booted.baseUrl}/api/agents/${viewerAgentSlug}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `JWT ${token}` },
      body: JSON.stringify(body),
    });

    expect(response.status).toBe(200);

    return (await response.json()) as { chatId: string | number };
  }

  function afterToolResult(request: StubChatRequest): { tool: Sent; next?: Sent } {
    const index = request.messages.findIndex(({ role }) => role === 'tool');

    return { tool: request.messages[index], next: request.messages[index + 1] };
  }

  function imageMessage(): Sent {
    return {
      role: 'user',
      content: [
        { type: 'text', text: 'The files from the tool results above:' },
        { type: 'image_url', image_url: { url: PNG_URL } },
      ],
    };
  }

  async function showTurn() {
    const pointer = await upload();

    model.respond(
      { toolCalls: [{ id: 'call-show', name: 'show_file', input: { pointer } }] },
      { text: 'A pixel.' },
    );

    const { chatId } = await post({ prompt: 'Show the frame.' });

    return { pointer, chatId };
  }

  it('sends the file in the same run and again on replay, and stores no bytes', async () => {
    const { pointer, chatId } = await showTurn();

    expect(afterToolResult(model.requests[1])).toEqual({
      tool: expect.objectContaining({ content: `[{"type":"text","text":"Showing ${pointer}."}]` }),
      next: expect.objectContaining(imageMessage()),
    });

    const stored = await booted.frogbot.find({
      collection: messagesSlug,
      where: { chat: { equals: chatId } },
      pagination: false,
      depth: 0,
      overrideAccess: true,
    });

    expect(JSON.stringify(stored.docs)).toContain('"shown":true');
    expect(JSON.stringify(stored.docs)).not.toContain(PNG.toString('base64'));

    model.respond({ text: 'Still a pixel.' });
    await post({ chatId, prompt: 'And again?' });

    expect(afterToolResult(model.requests[2]).next).toEqual(
      expect.objectContaining(imageMessage()),
    );
  });

  it("shows the model a Figma frame's preview, and the chat its card", async () => {
    const realFetch = globalThis.fetch;
    const figmaCalls: URL[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));

      if (url.hostname !== 'api.figma.com' && url.hostname !== 'cdn.figma.test') {
        return realFetch(input, init);
      }

      figmaCalls.push(url);

      if (url.pathname.endsWith('/nodes')) {
        return Promise.resolve(
          Response.json({
            name: 'Landing',
            nodes: {
              '1:50': {
                document: {
                  id: '1:50',
                  name: 'Mobile',
                  type: 'FRAME',
                  absoluteBoundingBox: { x: 0, y: 0, width: 375, height: 812 },
                },
              },
            },
          }),
        );
      }

      if (url.pathname.startsWith('/v1/images/')) {
        return Promise.resolve(
          Response.json({ err: null, images: { '1:50': 'https://cdn.figma.test/mobile.png' } }),
        );
      }

      return Promise.resolve(new Response(new Uint8Array(PNG)));
    });

    model.respond(
      {
        toolCalls: [
          {
            id: 'call-figma',
            name: 'figma_renderPreview',
            input: { link: 'https://www.figma.com/design/AbC123/Landing?node-id=1-50' },
          },
        ],
      },
      { text: 'The mobile frame.' },
    );

    const { chatId } = await post({ prompt: 'Show me the mobile frame.' });

    vi.mocked(globalThis.fetch).mockRestore();

    expect(figmaCalls.map((url) => `${url.hostname}${url.pathname}`)).toEqual([
      'api.figma.com/v1/files/AbC123/nodes',
      'api.figma.com/v1/images/AbC123',
      'cdn.figma.test/mobile.png',
    ]);

    const { tool, next } = afterToolResult(model.requests[1]);

    expect(tool.content).toMatch(/Preview of \\"Mobile\\" \(node 1:50\), 724×1568 px/);
    expect(next).toEqual(expect.objectContaining(imageMessage()));

    const stored = await booted.frogbot.find({
      collection: messagesSlug,
      where: { chat: { equals: chatId } },
      pagination: false,
      depth: 0,
      overrideAccess: true,
    });

    const text = JSON.stringify(stored.docs);

    expect(text).toContain('"filename":"Mobile.png"');
    expect(text).toContain('"nodeId":"1:50"');
    expect(text).not.toContain(PNG.toString('base64'));

    const viewer = booted.frogbot.config.agents?.find(({ slug }) => slug === viewerAgentSlug);
    const preview = viewer?.tools?.find(
      (candidate) => 'slug' in candidate && candidate.slug === 'figma_renderPreview',
    );

    expect(preview).toMatchObject({ component: '@frogbotai/ui/chat#SavedImageToolRender' });
  });

  it('names a file deleted since the call in a line', async () => {
    const { pointer, chatId } = await showTurn();

    await booted.frogbot.delete({
      collection: CHAT_ASSETS_SLUG,
      id: pointer.slice('asset:'.length),
      overrideAccess: true,
    });

    model.respond({ text: 'Gone.' });
    await post({ chatId, prompt: 'And now?' });

    await vi.waitFor(() => expect(model.requests).toHaveLength(3));

    expect(afterToolResult(model.requests[2])).toEqual({
      tool: expect.objectContaining({
        content: `[{"type":"text","text":"Showing ${pointer}."},{"type":"text","text":"[Can't read ${pointer}: the file couldn't be loaded]"}]`,
      }),
      next: expect.objectContaining({ role: 'assistant' }),
    });
  });

  describe('a trusted run', () => {
    async function trustedTurn(chatId: string | number, prompt: string) {
      const result = await booted.frogbot.agents[viewerAgentSlug].streamMessage({
        req: await booted.frogbot.createRequest({}),
        chatId,
        prompt,
        overrideAccess: true,
      });

      if (!('persistence' in result)) throw new Error('Expected the turn to start.');

      await result.consumeStream();
      await result.persistence;
    }

    async function ownerlessChat() {
      const chat = await booted.frogbot.create({
        collection: 'chats',
        data: { agent: viewerAgentSlug },
        overrideAccess: true,
      });

      return chat.id;
    }

    it("reads no asset from outside its own chat, as readPieceFile doesn't", async () => {
      const pointer = await upload();
      const chatId = await ownerlessChat();

      model.respond(
        { toolCalls: [{ id: 'call-show', name: 'show_file', input: { pointer } }] },
        { text: 'Nothing.' },
      );

      await trustedTurn(chatId, 'Show the frame.');

      expect(JSON.stringify(model.requests[1])).not.toContain(PNG.toString('base64'));
      expect(JSON.stringify(model.requests[1])).toContain(`[Can't read ${pointer}`);
    });

    it("reads its own chat's asset with the run's access, also on replay", async () => {
      const pointer = await upload();
      const chatId = await ownerlessChat();

      await booted.frogbot.update({
        collection: CHAT_ASSETS_SLUG,
        id: pointer.slice('asset:'.length),
        data: { chat: chatId },
        overrideAccess: true,
      });

      model.respond(
        { toolCalls: [{ id: 'call-show', name: 'show_file', input: { pointer } }] },
        { text: 'A pixel.' },
      );

      await trustedTurn(chatId, 'Show the frame.');

      expect(afterToolResult(model.requests[1]).next).toEqual(
        expect.objectContaining(imageMessage()),
      );

      model.respond({ text: 'Still a pixel.' });
      await trustedTurn(chatId, 'And again?');

      expect(afterToolResult(model.requests[2]).next).toEqual(
        expect.objectContaining(imageMessage()),
      );
    });
  });
});
