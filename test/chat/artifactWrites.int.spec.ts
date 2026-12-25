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

describe('chat artifact writes', () => {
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
      incoming: [{ id: `aw-${++sequence}`, role: 'user', parts: [{ type: 'text', text: 'Hi' }] }],
      tools: {},
    });

    const ctx: ToolCtx = {
      req,
      agent: { slug: generalAgentSlug, runId: `aw-run-${sequence}`, chatId },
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

  function rest(
    method: string,
    pathname: string,
    token: string | undefined,
    data?: Record<string, unknown>,
  ): Promise<Response> {
    return booted.frogbot.handleRequest(
      new Request(`http://localhost/api/${CHAT_ARTIFACTS_SLUG}${pathname}`, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: `JWT ${token}` } : {}),
        },
        ...(data ? { body: JSON.stringify(data) } : {}),
      }),
    );
  }

  async function stored(id: number | string) {
    return booted.frogbot.findByID({
      collection: CHAT_ARTIFACTS_SLUG,
      id,
      depth: 0,
      overrideAccess: true,
    }) as Promise<{ content: unknown; revision: number; chat: unknown; kind: string }>;
  }

  async function versionCount(id: number | string): Promise<number> {
    const { totalDocs } = await booted.frogbot.findVersions({
      collection: CHAT_ARTIFACTS_SLUG,
      where: { parent: { equals: id } },
      depth: 0,
      limit: 0,
      overrideAccess: true,
    });

    return totalDocs;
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

  it('a REST update that fails validation leaves content and revision unchanged', async () => {
    const { user, token } = await signIn('owner@frogbot.local');
    const { ctx } = await chatFor(user);
    const created = (await tool('artifact_create')(
      { kind: 'document', title: 'T', content: 'original' },
      ctx,
    )) as Written;

    const response = await rest('PATCH', `/${created.id}`, token, {
      content: 'should not save',
      revision: 1,
      assets: ['not-an-id'],
    });

    expect(response.status).toBe(400);
    expect(await stored(created.id)).toMatchObject({ content: 'original', revision: 1 });

    const missingAsset = await rest('PATCH', `/${created.id}`, token, {
      content: 'should not save either',
      revision: 1,
      assets: [987654],
    });

    expect(missingAsset.ok).toBe(false);
    expect(await stored(created.id)).toMatchObject({ content: 'original', revision: 1 });

    expect(
      (await rest('PATCH', `/${created.id}`, token, { content: 'saved', revision: 1 })).status,
    ).toBe(200);
    expect(await stored(created.id)).toMatchObject({ content: 'saved', revision: 2 });
  });

  it('refuses anonymous REST create and update in a chat that has no user', async () => {
    const chat = await booted.frogbot.create({
      collection: chatsSlug,
      data: { title: 'Scheduled run', agent: agentSlug },
      overrideAccess: true,
    });

    const created = await rest('POST', '', undefined, {
      kind: 'document',
      title: 'Anon',
      content: 'anonymous write',
      chat: chat.id,
    });

    expect(created.status).toBe(403);

    const seeded = await booted.frogbot.create({
      collection: CHAT_ARTIFACTS_SLUG,
      data: { kind: 'document', title: 'Seeded', content: 'seeded', chat: chat.id },
      overrideAccess: true,
    });

    const patched = await rest('PATCH', `/${seeded.id}`, undefined, { content: 'pwned' });

    expect(patched.status).toBe(403);
    expect(await stored(seeded.id)).toMatchObject({ content: 'seeded' });
  });

  it('an agent in one chat cannot write or edit an artifact from another chat of the same user', async () => {
    const { user } = await signIn('owner@frogbot.local');
    const first = await chatFor(user);
    const second = await chatFor(user);
    const created = (await tool('artifact_create')(
      { kind: 'document', title: 'A', content: 'chat one text' },
      first.ctx,
    )) as Written;

    await expect(
      tool('artifact_write')({ id: created.id, baseRevision: 1, content: 'hijack' }, second.ctx),
    ).rejects.toThrow('Artifact not found');
    await expect(
      tool('artifact_edit')(
        { id: created.id, baseRevision: 1, find: 'one', replace: 'two' },
        second.ctx,
      ),
    ).rejects.toThrow('Artifact not found');

    expect(await stored(created.id)).toMatchObject({ content: 'chat one text', revision: 1 });
  });

  it('ignores a client-set revision, updatedBy, chat and kind', async () => {
    const owner = await signIn('owner@frogbot.local');
    const stranger = await signIn('stranger@frogbot.local');
    const { chatId } = await chatFor(owner.user);
    const other = await chatFor(stranger.user);

    const createdResponse = await rest('POST', '', owner.token, {
      kind: 'document',
      title: 'T',
      content: 'x',
      chat: chatId,
      revision: 50,
      updatedBy: 'agent',
    });

    expect(createdResponse.status).toBe(201);

    const { doc } = (await createdResponse.json()) as {
      doc: { id: number; revision: number; updatedBy: string };
    };

    expect(doc).toMatchObject({ revision: 1, updatedBy: 'person' });

    const patched = await rest('PATCH', `/${doc.id}`, owner.token, {
      content: 'y',
      updatedBy: 'agent',
      chat: other.chatId,
      kind: 'other',
    });

    expect(patched.status).toBe(200);

    const after = await stored(doc.id);

    expect(after).toMatchObject({ revision: 2, kind: 'document', content: 'y' });
    expect(String((after.chat as { id?: unknown }).id ?? after.chat)).toBe(String(chatId));
    expect((after as unknown as { updatedBy: string }).updatedBy).toBe('person');

    await rest('PATCH', `/${doc.id}`, owner.token, { chat: null });

    const kept = (await stored(doc.id)).chat;

    expect(String((kept as { id?: unknown } | null)?.id ?? kept)).toBe(String(chatId));
  });

  it('REST returns 409 with the conflict data for a stale or future revision', async () => {
    const { user, token } = await signIn('owner@frogbot.local');
    const { ctx } = await chatFor(user);
    const created = (await tool('artifact_create')(
      { kind: 'document', title: 'T', content: 'v1' },
      ctx,
    )) as Written;

    expect(
      (await rest('PATCH', `/${created.id}`, token, { content: 'v2', revision: 1 })).status,
    ).toBe(200);

    for (const revision of [1, 7]) {
      const response = await rest('PATCH', `/${created.id}`, token, { content: 'lost', revision });
      const body = (await response.json()) as { errors?: Array<{ data?: unknown }> };

      expect(response.status).toBe(409);
      expect(JSON.stringify(body)).toContain('version_conflict');
      expect(JSON.stringify(body)).toContain('"currentRevision":2');
      expect(JSON.stringify(body)).toContain('"latestContent":"v2"');
    }

    expect(await stored(created.id)).toMatchObject({ content: 'v2', revision: 2 });
  });

  it('refuses the owner’s bulk delete, and deletes leave no orphan versions', async () => {
    const { user, token } = await signIn('owner@frogbot.local');
    const { chatId, ctx } = await chatFor(user);
    const a = (await tool('artifact_create')(
      { kind: 'document', title: 'A', content: 'a' },
      ctx,
    )) as Written;

    const b = (await tool('artifact_create')(
      { kind: 'document', title: 'B', content: 'b' },
      ctx,
    )) as Written;

    await tool('artifact_write')({ id: a.id, baseRevision: 1, content: 'a2' }, ctx);

    await rest('DELETE', '?where[kind][equals]=document', token);

    expect(await stored(a.id)).toMatchObject({ content: 'a2' });
    expect(await stored(b.id)).toMatchObject({ content: 'b' });

    expect((await rest('DELETE', `/${b.id}`, token)).status).toBe(200);
    expect(await versionCount(b.id)).toBe(0);

    expect(await versionCount(a.id)).toBe(2);

    await booted.frogbot.delete({ collection: chatsSlug, id: chatId, overrideAccess: true });

    expect(await versionCount(a.id)).toBe(0);
  });

  it('artifact_edit treats find and replace as literal text', async () => {
    const { user } = await signIn('owner@frogbot.local');
    const { ctx } = await chatFor(user);
    const created = (await tool('artifact_create')(
      { kind: 'document', title: 'T', content: 'price (a.b)* here; (a.b)* there' },
      ctx,
    )) as Written;

    const single = (await tool('artifact_edit')(
      { id: created.id, baseRevision: 1, find: '(a.b)* here', replace: "$& $1 $$ $` $'" },
      ctx,
    )) as Written;

    expect(single.revision).toBe(2);

    const all = (await tool('artifact_edit')(
      { id: created.id, baseRevision: 2, find: '(a.b)*', replace: '$&!', all: true },
      ctx,
    )) as Written;

    expect(all.revision).toBe(3);
    expect(await stored(created.id)).toMatchObject({
      content: "price $& $1 $$ $` $'; $&! there",
    });

    await expect(
      tool('artifact_edit')({ id: created.id, baseRevision: 3, find: 'absent', replace: 'x' }, ctx),
    ).rejects.toThrow('matched nothing');
  });

  it('a person save right after an agent write starts a new version, not a merge into the agent’s', async () => {
    const { user, token } = await signIn('owner@frogbot.local');
    const { ctx } = await chatFor(user);
    const created = (await tool('artifact_create')(
      { kind: 'document', title: 'T', content: 'p0' },
      ctx,
    )) as Written;

    expect((await rest('PATCH', `/${created.id}`, token, { content: 'p1' })).status).toBe(200);

    await tool('artifact_write')({ id: created.id, baseRevision: 2, content: 'agent' }, ctx);

    expect((await rest('PATCH', `/${created.id}`, token, { content: 'p2' })).status).toBe(200);
    expect((await rest('PATCH', `/${created.id}`, token, { content: 'p3' })).status).toBe(200);

    const { docs } = await booted.frogbot.findVersions({
      collection: CHAT_ARTIFACTS_SLUG,
      where: { parent: { equals: created.id } },
      sort: 'createdAt',
      depth: 0,
      overrideAccess: true,
    });

    expect(
      (docs as unknown as Array<{ version: { content: string; updatedBy: string } }>).map(
        ({ version }) => [version.updatedBy, version.content],
      ),
    ).toEqual([
      ['agent', 'p0'],
      ['person', 'p1'],
      ['agent', 'agent'],
      ['person', 'p3'],
    ]);
  });

  async function userlessChat() {
    return booted.frogbot.create({
      collection: chatsSlug,
      data: { title: 'Scheduled run', agent: agentSlug },
      overrideAccess: true,
    });
  }

  it('anonymous local-API delete with overrideAccess:false is refused in a user-less chat', async () => {
    const chat = await userlessChat();
    const seeded = await booted.frogbot.create({
      collection: CHAT_ARTIFACTS_SLUG,
      data: { kind: 'document', title: 'Seeded', content: 'seeded', chat: chat.id },
      overrideAccess: true,
    });

    await expect(
      booted.frogbot.update({
        collection: chatsSlug,
        id: chat.id,
        data: { title: 'anon' },
        overrideAccess: false,
      }),
    ).rejects.toThrow();

    await expect(
      booted.frogbot.delete({
        collection: CHAT_ARTIFACTS_SLUG,
        id: seeded.id,
        overrideAccess: false,
      }),
    ).rejects.toThrow();

    expect(await stored(seeded.id)).toMatchObject({ content: 'seeded' });
  });

  it('a run that can create an artifact can read it back', async () => {
    const chat = await userlessChat();
    const req = await booted.frogbot.createRequest({});
    const ctx: ToolCtx = {
      req,
      agent: { slug: generalAgentSlug, runId: 'aw-userless', chatId: chat.id },
      overrideAccess: false,
    };

    const created = (await tool('artifact_create')(
      { kind: 'document', title: 'T', content: 'x' },
      ctx,
    )) as Written;

    expect(await tool('artifact_read')({ id: created.id }, ctx)).toMatchObject({ content: 'x' });
  });

  it('an anonymous run’s artifact tools leave artifacts in other user-less chats alone', async () => {
    const chat = await userlessChat();
    const other = await userlessChat();
    const victim = await booted.frogbot.create({
      collection: CHAT_ARTIFACTS_SLUG,
      data: { kind: 'document', title: 'Other', content: 'other', chat: other.id },
      overrideAccess: true,
    });

    const req = await booted.frogbot.createRequest({});
    const ctx: ToolCtx = {
      req,
      agent: { slug: generalAgentSlug, runId: 'aw-scoped', chatId: chat.id },
      overrideAccess: false,
    };

    await tool('artifact_create')({ kind: 'document', title: 'T', content: 'mine' }, ctx);

    await expect(
      booted.frogbot.update({
        collection: CHAT_ARTIFACTS_SLUG,
        id: victim.id,
        data: { content: 'pwned' },
        req,
        overrideAccess: false,
      }),
    ).rejects.toThrow();

    expect(await stored(victim.id)).toMatchObject({ content: 'other', revision: 1 });
  });

  it('restoring an older version saves it as a new revision', async () => {
    const { user } = await signIn('owner@frogbot.local');
    const { ctx } = await chatFor(user);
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

    await booted.frogbot.restoreVersion({
      collection: CHAT_ARTIFACTS_SLUG,
      id: docs[0].id,
      overrideAccess: true,
    });

    expect(await stored(created.id)).toMatchObject({ content: 'first', revision: 3 });
  });
});
