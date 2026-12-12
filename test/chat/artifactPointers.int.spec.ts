import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ToolCtx } from 'frogbot';
import { resolveChatContext } from 'frogbot/test';
import { commitTransaction, initTransaction } from 'payload';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { CHAT_ARTIFACTS_SLUG } from '../../packages/frogbot/src/artifacts/collection.js';
import { branchChat } from '../../packages/frogbot/src/chat/branchChat.js';
import { toPayloadRequest } from '../../packages/frogbot/src/seams/request.js';
import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import { generalAgentSlug } from './config.js';
import { agentSlug, messagesSlug, usersSlug } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type Written = { id: number | string; revision: number };

describe('artifact pointers and parallel writes', () => {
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

  async function branchWith(parts: (created: Written) => unknown[]) {
    const req = await owner();
    const { chatId, ctx } = await chatCtx(req);
    const created = (await tool('artifact_create')(
      { kind: 'document', title: 'Launch brief', content: 'v1' },
      ctx,
    )) as Written;

    const message = await booted.frogbot.create({
      collection: messagesSlug,
      data: {
        id: `ap-msg-${++sequence}`,
        chat: chatId as never,
        role: 'assistant',
        parts: parts(created) as never,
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

    const branch = await chatCtx(req, branched.chatId);

    return { created, parts: docs[0].parts as Array<Record<string, any>>, branch };
  }

  it('a branch: a tool part whose input names the artifact as artifact:<id> is remapped', async () => {
    const { parts, branch } = await branchWith((c) => [
      {
        type: 'dynamic-tool',
        toolName: 'artifact_write',
        toolCallId: 'w1',
        state: 'output-available',
        input: { id: `artifact:${c.id}`, baseRevision: 1, content: 'v1' },
        output: c,
      },
    ]);

    await expect(
      tool('artifact_read')({ id: parts[0].input.id }, branch.ctx),
    ).resolves.toMatchObject({ content: 'v1' });
  });

  it('a branch: an artifact_list output names the copies', async () => {
    const { parts, branch } = await branchWith((c) => [
      {
        type: 'dynamic-tool',
        toolName: 'artifact_list',
        toolCallId: 'l1',
        state: 'output-available',
        input: {},
        output: [{ ...c, updatedBy: 'agent' }],
      },
    ]);

    await expect(
      tool('artifact_read')({ id: parts[0].output[0].id }, branch.ctx),
    ).resolves.toMatchObject({ content: 'v1' });
  });

  it('artifact_list lists only this chat, newest first; pointer forms resolve', async () => {
    const req = await owner();
    const a = await chatCtx(req);
    const b = await chatCtx(req);
    const one = (await tool('artifact_create')(
      { kind: 'document', title: 'One', content: 'one' },
      a.ctx,
    )) as Written;

    const two = (await tool('artifact_create')(
      { kind: 'document', title: 'Two', content: 'two' },
      a.ctx,
    )) as Written;

    await tool('artifact_create')({ kind: 'document', title: 'Other', content: 'x' }, b.ctx);
    const listed = (await tool('artifact_list')({}, a.ctx)) as Written[];

    expect(listed.map((d) => String(d.id))).toEqual([String(two.id), String(one.id)]);
    expect(await tool('artifact_read')({ id: `artifact:${one.id}` }, a.ctx)).toMatchObject({
      content: 'one',
    });
    await expect(tool('artifact_read')({ id: 'artifact:' }, a.ctx)).rejects.toThrow();
    await expect(tool('artifact_read')({ id: `artifact:${one.id}` }, b.ctx)).rejects.toThrow();
  });

  it('parallel writes sharing a run req inside a transaction: the saved write survives the loser', async () => {
    const req = await owner();
    const { ctx } = await chatCtx(req);
    const created = (await tool('artifact_create')(
      { kind: 'document', title: 'T', content: 'v1' },
      ctx,
    )) as Written;

    const preq = toPayloadRequest(req as never);
    await initTransaction(preq);
    const results = await Promise.all([
      tool('artifact_write')({ id: created.id, baseRevision: 1, content: 'A' }, ctx),
      tool('artifact_write')({ id: created.id, baseRevision: 1, content: 'B' }, ctx),
    ]);

    await commitTransaction(preq);
    const saved = results.find((r: any) => r.revision === 2) as any;

    expect(saved).toBeDefined();
    expect(results.filter((r: any) => r.code === 'version_conflict')).toHaveLength(1);

    const row = await stored(created.id);

    expect(row.revision).toBe(2);
  });
});
