import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ToolCtx } from 'frogbot';
import { resolveChatContext } from 'frogbot/test';
import { saveChatAsset } from 'frogbot/tools';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { CHAT_ARTIFACTS_SLUG } from '../../packages/frogbot/src/artifacts/collection.js';
import { branchChat } from '../../packages/frogbot/src/chat/branchChat.js';
import { CHAT_ASSETS_SLUG } from '../../packages/frogbot/src/chat/collections/assets.js';
import { DEFAULT_CHATS_SLUG } from '../../packages/frogbot/src/chat/resolveChatCollections.js';
import { toPayloadRequest } from '../../packages/frogbot/src/seams/request.js';
import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import { generalAgentSlug } from './config.js';
import { agentSlug, messagesSlug, usersSlug } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type Written = { id: number | string; revision: number };

describe('chat artifact lifecycle', () => {
  let booted: BootedFrogBot;
  let sequence = 0;
  let restoreDb: (() => void) | undefined;

  async function owner() {
    const user = await booted.frogbot.create({
      collection: usersSlug,
      data: { email: `owner-${++sequence}@frogbot.local`, password: 'frogbot-int-password' },
      overrideAccess: true,
    });

    return booted.frogbot.createRequest({ user: { ...user, collection: usersSlug } } as never);
  }

  async function chatCtx(req: Awaited<ReturnType<typeof owner>>, chatId?: number | string) {
    const id =
      chatId ??
      (
        await resolveChatContext({
          req,
          agentSlug,
          incoming: [
            { id: `al-${++sequence}`, role: 'user', parts: [{ type: 'text', text: 'Hi' }] },
          ],
          tools: {},
        })
      ).chatId;

    const ctx: ToolCtx = {
      req,
      agent: { slug: generalAgentSlug, runId: `al-run-${++sequence}`, chatId: id },
      overrideAccess: false,
    };

    return { chatId: id, ctx };
  }

  function tool(slug: string) {
    const found = booted.frogbot.agents.general.config.tools?.find(
      (candidate) => candidate.slug === slug,
    );

    const execute = found && 'execute' in found ? found.execute : undefined;

    if (!execute) throw new Error(`No ${slug} tool.`);

    return (input: unknown, ctx: ToolCtx) => execute(input, ctx) as Promise<unknown>;
  }

  async function stored(id: number | string) {
    return booted.frogbot.findByID({
      collection: CHAT_ARTIFACTS_SLUG,
      id,
      depth: 0,
      overrideAccess: true,
    }) as Promise<{ content: unknown; revision: number; chat: unknown }>;
  }

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'chat-artifacts');
  });

  afterAll(async () => {
    await booted.shutdown();
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
  });

  afterEach(() => {
    restoreDb?.();
    restoreDb = undefined;
  });

  it('a branch gets its own copy of the chat’s artifacts, and its tool parts name the copies', async () => {
    const req = await owner();
    const { chatId, ctx } = await chatCtx(req);
    const created = (await tool('artifact_create')(
      { kind: 'document', title: 'Launch brief', content: 'v1' },
      ctx,
    )) as Written;

    const message = await booted.frogbot.create({
      collection: messagesSlug,
      data: {
        id: `al-msg-${++sequence}`,
        chat: chatId as never,
        role: 'assistant',
        parts: [
          {
            type: 'dynamic-tool',
            toolName: 'artifact_create',
            toolCallId: 'c1',
            state: 'output-available',
            input: { kind: 'document', title: 'Launch brief', content: 'v1' },
            output: created,
          },
        ],
      },
      overrideAccess: true,
    });

    const branched = await branchChat({ req: req as never, chatId, messageId: message.id });
    const { docs } = await booted.frogbot.find({
      collection: messagesSlug,
      where: { chat: { equals: branched.chatId } },
      sort: '-createdAt',
      depth: 0,
      overrideAccess: true,
    });

    const part = (docs[0].parts as Array<{ output: Written; input: Record<string, unknown> }>)[0];

    expect(String(part.output.id)).not.toBe(String(created.id));

    const branch = await chatCtx(req, branched.chatId);

    expect(await tool('artifact_read')({ id: part.output.id }, branch.ctx)).toMatchObject({
      content: 'v1',
    });

    await tool('artifact_write')(
      { id: part.output.id, baseRevision: part.output.revision, content: 'branch' },
      branch.ctx,
    );

    expect(await stored(created.id)).toMatchObject({ content: 'v1' });
  });

  it('deleting a chat keeps an asset that another chat’s artifact still names', async () => {
    const req = await owner();
    const source = await chatCtx(req);
    const other = await chatCtx(req);
    const asset = await saveChatAsset({
      ctx: source.ctx,
      filename: 'chart.png',
      mimeType: 'image/png',
      data: Buffer.from('png'),
    });

    await tool('artifact_create')(
      { kind: 'document', title: 'Report', content: `![Chart](asset:${asset.id})` },
      other.ctx,
    );

    const before = await booted.frogbot.findByID({
      collection: CHAT_ASSETS_SLUG,
      id: asset.id,
      depth: 0,
      overrideAccess: true,
    });

    expect(String((before as { chat: unknown }).chat)).toBe(String(source.chatId));

    await booted.frogbot.update({
      collection: DEFAULT_CHATS_SLUG,
      id: source.chatId,
      data: { deletedAt: new Date().toISOString() },
      overrideAccess: true,
      trash: true,
    });

    await booted.frogbot.delete({
      collection: DEFAULT_CHATS_SLUG,
      id: source.chatId,
      overrideAccess: true,
      trash: true,
    });

    const kept = await booted.frogbot.findByID({
      collection: CHAT_ASSETS_SLUG,
      id: asset.id,
      depth: 0,
      overrideAccess: true,
      disableErrors: true,
    });

    expect(kept && String((kept as { chat: unknown }).chat)).toBe(String(other.chatId));
  });

  it('a branch’s copied panel context names the copied artifact, not the source', async () => {
    const req = await owner();
    const { chatId, ctx } = await chatCtx(req);
    const created = (await tool('artifact_create')(
      { kind: 'document', title: 'Launch brief', content: 'v1' },
      ctx,
    )) as Written;

    await booted.frogbot.create({
      collection: messagesSlug,
      data: {
        id: `al-msg-${++sequence}`,
        chat: chatId as never,
        role: 'assistant',
        parts: [
          {
            type: 'dynamic-tool',
            toolName: 'artifact_create',
            toolCallId: 'c2',
            state: 'output-available',
            input: { kind: 'document', title: 'Launch brief', content: 'v1' },
            output: created,
          },
        ],
      },
      overrideAccess: true,
    });

    const question = await booted.frogbot.create({
      collection: messagesSlug,
      data: {
        id: `al-msg-${++sequence}`,
        chat: chatId as never,
        role: 'user',
        parts: [
          { type: 'text', text: 'Shorten it' },
          {
            type: 'data-panel-context',
            data: { kind: 'artifact', id: String(created.id), label: 'Launch brief' },
          },
          {
            type: 'data-panel-context',
            data: { kind: 'file', id: String(created.id), label: 'report.pdf' },
          },
        ],
      },
      overrideAccess: true,
    });

    const branched = await branchChat({ req: req as never, chatId, messageId: question.id });
    const { docs } = await booted.frogbot.find({
      collection: messagesSlug,
      where: { chat: { equals: branched.chatId } },
      depth: 0,
      overrideAccess: true,
    });

    const contexts = docs
      .flatMap((doc) => doc.parts as Array<{ type: string; data?: { kind: string; id: string } }>)
      .filter((part) => part.type === 'data-panel-context');

    const artifact = contexts.find((part) => part.data?.kind === 'artifact');
    const file = contexts.find((part) => part.data?.kind === 'file');

    expect(artifact?.data?.id).toBeDefined();
    expect(artifact?.data?.id).not.toBe(String(created.id));
    expect(file?.data?.id).toBe(String(created.id));

    const branch = await chatCtx(req, branched.chatId);

    expect(
      await tool('artifact_read')({ id: `artifact:${artifact!.data!.id}` }, branch.ctx),
    ).toMatchObject({ content: 'v1' });
  });

  it('a restore that races another write is refused instead of overwriting it', async () => {
    const req = await owner();
    const { ctx } = await chatCtx(req);
    const created = (await tool('artifact_create')(
      { kind: 'document', title: 'T', content: 'first' },
      ctx,
    )) as Written;

    await tool('artifact_write')({ id: created.id, baseRevision: 1, content: 'second' }, ctx);

    const { docs } = await booted.frogbot.findVersions({
      collection: CHAT_ARTIFACTS_SLUG,
      where: { parent: { equals: created.id } },
      sort: 'createdAt',
      depth: 0,
      overrideAccess: true,
    });

    const db = toPayloadRequest(req as never).payload.db;
    const updateOne = db.updateOne;
    let raced = false;

    restoreDb = () => {
      db.updateOne = updateOne;
    };

    db.updateOne = async function (this: typeof db, args) {
      if (!raced && args.collection === CHAT_ARTIFACTS_SLUG && args.id !== undefined) {
        raced = true;

        await updateOne.call(this, {
          collection: CHAT_ARTIFACTS_SLUG,
          id: created.id,
          data: { content: 'agent', revision: 3, updatedBy: 'agent' },
        });
      }

      return updateOne.call(this, args);
    };

    await expect(
      booted.frogbot.restoreVersion({
        collection: CHAT_ARTIFACTS_SLUG,
        id: docs[0].id,
        overrideAccess: true,
      }),
    ).rejects.toMatchObject({ code: 'artifact.version-conflict' });

    expect(await stored(created.id)).toMatchObject({ content: 'agent', revision: 3 });
  });
});
