import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ToolCtx } from 'frogbot';
import { resolveChatContext } from 'frogbot/test';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { CHAT_ARTIFACTS_SLUG } from '../../packages/frogbot/src/artifacts/collection.js';
import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import { generalAgentSlug } from './config.js';
import { agentSlug, chatsSlug, usersSlug } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const password = 'frogbot-int-password';

type Written = { id: number | string; revision: number };

type Conflict = {
  code: 'version_conflict';
  currentRevision: number;
  updatedBy: 'agent' | 'person';
  latestContent: unknown;
};

type Version = {
  createdAt: string;
  version: { content: string; updatedBy: string; revision: number };
};

describe('chat artifacts', () => {
  let booted: BootedFrogBot;
  let sequence = 0;

  async function signIn(email: string) {
    const user = await booted.frogbot.create({
      collection: usersSlug,
      data: { email, password },
      overrideAccess: true,
    });

    const response = await booted.frogbot.handleRequest(
      new Request(`http://localhost/api/${usersSlug}/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      }),
    );

    const { token } = (await response.json()) as { token: string };

    return { user, token };
  }

  async function chatFor(user: { id: number | string }) {
    const req = await booted.frogbot.createRequest({
      user: { ...user, collection: usersSlug },
    } as never);

    const { chatId } = await resolveChatContext({
      req,
      agentSlug,
      incoming: [{ id: `chat-${++sequence}`, role: 'user', parts: [{ type: 'text', text: 'Hi' }] }],
      tools: {},
    });

    const ctx: ToolCtx = {
      req,
      agent: { slug: generalAgentSlug, runId: `run-${sequence}`, chatId },
      overrideAccess: false,
    };

    return { chatId, ctx };
  }

  function tool(slug: string) {
    const found = booted.frogbot.agents.general.config.tools?.find(
      (candidate) => candidate.slug === slug,
    );

    const execute = found && 'execute' in found ? found.execute : undefined;

    if (!execute) throw new Error(`No ${slug} tool.`);

    return (input: unknown, ctx: ToolCtx) => execute(input, ctx) as Promise<unknown>;
  }

  async function patch(
    id: number | string,
    token: string,
    data: Record<string, unknown>,
  ): Promise<Response> {
    return booted.frogbot.handleRequest(
      new Request(`http://localhost/api/${CHAT_ARTIFACTS_SLUG}/${id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', authorization: `JWT ${token}` },
        body: JSON.stringify(data),
      }),
    );
  }

  async function versions(id: number | string): Promise<Version[]> {
    const { docs } = await booted.frogbot.findVersions({
      collection: CHAT_ARTIFACTS_SLUG,
      where: { parent: { equals: id } },
      sort: 'createdAt',
      depth: 0,
      overrideAccess: true,
    });

    return docs as unknown as Version[];
  }

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'chat-artifacts');
  });

  afterAll(async () => {
    vi.useRealTimers();
    await booted.shutdown();
  });

  beforeEach(async () => {
    vi.useRealTimers();
    await clearAndSeed(booted.frogbot, 'empty');
  });

  it('refuses a stale agent write with the person’s content, and versions mark who saved', async () => {
    const { user, token } = await signIn('owner@frogbot.local');
    const { ctx } = await chatFor(user);

    const created = (await tool('artifact_create')(
      { kind: 'document', title: 'Plan', content: '# Plan\n\nDraft one.' },
      ctx,
    )) as Written;

    expect(created.revision).toBe(1);

    const saved = await patch(created.id, token, {
      content: '# Plan\n\nThe person’s edit.',
      revision: 1,
    });

    expect(saved.status).toBe(200);

    const stale = (await tool('artifact_write')(
      { id: created.id, baseRevision: 1, content: '# Plan\n\nAgent rewrite.' },
      ctx,
    )) as Conflict;

    expect(stale).toEqual({
      code: 'version_conflict',
      currentRevision: 2,
      updatedBy: 'person',
      latestContent: '# Plan\n\nThe person’s edit.',
    });

    const retried = (await tool('artifact_write')(
      {
        id: created.id,
        baseRevision: 2,
        content: '# Plan\n\nThe person’s edit.\n\nAgent addition.',
      },
      ctx,
    )) as Written;

    expect(retried.revision).toBe(3);

    expect(
      (await versions(created.id)).map(({ version }) => [version.updatedBy, version.revision]),
    ).toEqual([
      ['agent', 1],
      ['person', 2],
      ['agent', 3],
    ]);
  });

  it('merges a person’s saves within a minute into one version and starts a new one after', async () => {
    const { user, token } = await signIn('owner@frogbot.local');
    const { ctx } = await chatFor(user);
    const created = (await tool('artifact_create')(
      { kind: 'document', title: 'Notes', content: 'a' },
      ctx,
    )) as Written;

    expect((await patch(created.id, token, { content: 'ab' })).status).toBe(200);
    expect((await patch(created.id, token, { content: 'abc' })).status).toBe(200);

    expect((await versions(created.id)).map(({ version }) => version.content)).toEqual([
      'a',
      'abc',
    ]);

    const [, merged] = await versions(created.id);

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(new Date(merged.createdAt).getTime() + 61_000));

    expect((await patch(created.id, token, { content: 'abcd' })).status).toBe(200);

    expect((await versions(created.id)).map(({ version }) => version.content)).toEqual([
      'a',
      'abc',
      'abcd',
    ]);
  });

  it('edits text by find and replace, and refuses an ambiguous match', async () => {
    const { user } = await signIn('owner@frogbot.local');
    const { ctx } = await chatFor(user);
    const created = (await tool('artifact_create')(
      { kind: 'document', title: 'T', content: 'one two one' },
      ctx,
    )) as Written;

    await expect(
      tool('artifact_edit')({ id: created.id, baseRevision: 1, find: 'one', replace: '1' }, ctx),
    ).rejects.toThrow('matched 2 times');

    const edited = (await tool('artifact_edit')(
      { id: created.id, baseRevision: 1, find: 'two', replace: '2' },
      ctx,
    )) as Written;

    expect(edited.revision).toBe(2);
    expect(await tool('artifact_read')({ id: created.id }, ctx)).toMatchObject({
      content: 'one 2 one',
      revision: 2,
      updatedBy: 'agent',
    });
  });

  it.each(['2026', 'true', 'null', '"quoted"', '[1, 2]', '{"a": 1}'])(
    'keeps a document whose whole text is %s as text, editable by the agent and the person',
    async (text) => {
      const { user, token } = await signIn('owner@frogbot.local');
      const { ctx } = await chatFor(user);
      const created = (await tool('artifact_create')(
        { kind: 'document', title: 'Year', content: text },
        ctx,
      )) as Written;

      expect(await tool('artifact_read')({ id: created.id }, ctx)).toMatchObject({
        content: text,
      });

      const edited = (await tool('artifact_edit')(
        { id: created.id, baseRevision: 1, find: text, replace: `${text} ` },
        ctx,
      )) as Written;

      expect(edited.revision).toBe(2);
      expect((await patch(created.id, token, { content: text, revision: 2 })).status).toBe(200);

      const response = await booted.frogbot.handleRequest(
        new Request(`http://localhost/api/${CHAT_ARTIFACTS_SLUG}/${created.id}`, {
          headers: { authorization: `JWT ${token}` },
        }),
      );

      expect(((await response.json()) as { content: unknown }).content).toBe(text);
      expect((await versions(created.id)).map(({ version }) => version.content)).toEqual([
        text,
        `${text} `,
        text,
      ]);
    },
  );

  it('keeps artifacts to their chat and its owner', async () => {
    const owner = await signIn('owner@frogbot.local');
    const stranger = await signIn('stranger@frogbot.local');
    const { ctx } = await chatFor(owner.user);
    const other = await chatFor(stranger.user);
    const created = (await tool('artifact_create')(
      { kind: 'document', title: 'Mine', content: 'x' },
      ctx,
    )) as Written;

    expect((await patch(created.id, stranger.token, { content: 'y' })).status).toBe(403);
    await expect(tool('artifact_read')({ id: created.id }, other.ctx)).rejects.toThrow(
      'Artifact not found',
    );

    const listed = await booted.frogbot.handleRequest(
      new Request(`http://localhost/api/${CHAT_ARTIFACTS_SLUG}`, {
        headers: { authorization: `JWT ${stranger.token}` },
      }),
    );

    expect(((await listed.json()) as { totalDocs: number }).totalDocs).toBe(0);
  });

  it('refuses a bulk update, so another chat can’t overwrite an artifact', async () => {
    const owner = await signIn('owner@frogbot.local');
    const stranger = await signIn('stranger@frogbot.local');
    const { ctx } = await chatFor(owner.user);
    const other = await chatFor(stranger.user);

    const created = (await tool('artifact_create')(
      { kind: 'document', title: 'Mine', content: 'secret plan' },
      ctx,
    )) as Written;

    await booted.frogbot.handleRequest(
      new Request(`http://localhost/api/${CHAT_ARTIFACTS_SLUG}?where[kind][equals]=document`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', authorization: `JWT ${stranger.token}` },
        body: JSON.stringify({ content: 'pwned', chat: other.chatId }),
      }),
    );

    const doc = await booted.frogbot.findByID({
      collection: CHAT_ARTIFACTS_SLUG,
      id: created.id,
      overrideAccess: true,
    });

    expect(doc).toMatchObject({ content: 'secret plan', revision: 1 });
  });

  it('saves only one of two writes made from the same revision', async () => {
    const { user } = await signIn('owner@frogbot.local');
    const { ctx } = await chatFor(user);

    const created = (await tool('artifact_create')(
      { kind: 'document', title: 'T', content: 'base' },
      ctx,
    )) as Written;

    const results = await Promise.all([
      tool('artifact_write')({ id: created.id, baseRevision: 1, content: 'A' }, ctx),
      tool('artifact_write')({ id: created.id, baseRevision: 1, content: 'B' }, ctx),
    ]);

    const saved = results.filter((result) => (result as Conflict).code !== 'version_conflict');
    const conflict = results.find((result) => (result as Conflict).code === 'version_conflict');

    expect(saved).toHaveLength(1);

    const winner = (await tool('artifact_read')({ id: created.id }, ctx)) as { content: string };

    expect(conflict).toMatchObject({
      currentRevision: 2,
      updatedBy: 'agent',
      latestContent: winner.content,
    });

    const merged = (await tool('artifact_write')(
      {
        id: created.id,
        baseRevision: (conflict as Conflict).currentRevision,
        content: `${String((conflict as Conflict).latestContent)} + merged`,
      },
      ctx,
    )) as Written;

    expect(merged.revision).toBe(3);
    expect(await tool('artifact_read')({ id: created.id }, ctx)).toMatchObject({
      content: `${winner.content} + merged`,
    });
  });

  it('rejects content that doesn’t fit the kind and deletes artifacts with their chat', async () => {
    const { user, token } = await signIn('owner@frogbot.local');
    const { chatId, ctx } = await chatFor(user);
    const created = (await tool('artifact_create')(
      { kind: 'document', title: 'T', content: 'x' },
      ctx,
    )) as Written;

    expect((await patch(created.id, token, { content: { not: 'markdown' } })).status).toBe(400);

    await booted.frogbot.delete({ collection: chatsSlug, id: chatId, overrideAccess: true });

    const { totalDocs } = await booted.frogbot.find({
      collection: CHAT_ARTIFACTS_SLUG,
      overrideAccess: true,
      limit: 0,
    });

    expect(totalDocs).toBe(0);
  });
});
