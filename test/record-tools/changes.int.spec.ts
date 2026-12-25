import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ToolChange, ToolCtx } from 'frogbot';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { viewableParts } from '../../packages/frogbot/dist/chat/turn/changeAccess.js';
import { toolChangeData } from '../../packages/frogbot/dist/chat/turn/changes.js';
import { toPayloadRequest } from '../../packages/frogbot/dist/seams/request.js';
import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { dealTools, postTools } from './config.js';
import type { RecordDeal, RecordUser } from './frogbot-types.js';
import type { Role } from './shared.js';
import { agentSlug, databasePath, dealsSlug, postsSlug, usersSlug } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const updateDeals = dealTools[7];
const updatePosts = postTools[7];

const SATURDAY = '2026-12-19T12:00:00.000Z';
const MONDAY = '2026-12-21T12:00:00.000Z';

describe('update_records changes', () => {
  let booted: BootedFrogBot;
  let editor: RecordUser;
  let users = 0;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'record-tools');
  });

  afterAll(async () => {
    await booted?.shutdown();
    await rm(databasePath, { force: true });
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
    editor = await createUser('editor', 'frogs');
  });

  function createUser(role: Role, team: string): Promise<RecordUser> {
    users += 1;

    return booted.frogbot.create({
      collection: usersSlug,
      data: { email: `deal-user-${users}@frogbot.test`, password: 'frogbot-test', role, team },
      overrideAccess: true,
    });
  }

  function createDeal(data: Partial<RecordDeal>): Promise<RecordDeal> {
    return booted.frogbot.create({
      collection: dealsSlug,
      data: { title: 'Harbor renewal', team: 'frogs', ...data },
      overrideAccess: true,
    });
  }

  async function ctx(user: RecordUser | null, overrideAccess = false): Promise<ToolCtx> {
    const req = await booted.frogbot.createRequest(
      user ? { user: { ...user, collection: usersSlug } } : {},
    );

    return { req, agent: { slug: agentSlug, runId: 'run-1' }, overrideAccess };
  }

  async function update(input: Parameters<typeof updateDeals.execute>[0], as = editor) {
    const callCtx = await ctx(as);
    const result = await updateDeals.execute(input, callCtx);
    const changes = await updateDeals.changes!(result, callCtx, input);
    const parts = await Promise.all(
      changes.map((change) => toolChangeData({ ctx: callCtx, toolCallId: 'call-1', change })),
    );

    return { result, changes, parts };
  }

  it('reports the date a hook saved, not the one the model sent, with labels and titles', async () => {
    const linked = await createDeal({ title: 'Birch expansion' });
    const deal = await createDeal({ closeDate: '2026-12-16T12:00:00.000Z', stage: 'qualified' });

    const { result, parts } = await update({
      collection: dealsSlug,
      id: deal.id,
      data: { closeDate: SATURDAY, stage: 'proposal', mirror: linked.id },
    });

    expect(result).toEqual({
      docs: [
        {
          id: deal.id,
          status: 'saved',
          changed: { closeDate: MONDAY, stage: 'proposal', mirror: linked.id },
        },
      ],
      errors: [],
    });

    expect(parts).toEqual([
      {
        toolCallId: 'call-1',
        collection: dealsSlug,
        id: deal.id,
        title: 'Harbor renewal',
        status: 'saved',
        fields: [
          { path: 'closeDate', label: 'Close Date', before: 'Dec 16, 2026', after: 'Dec 21, 2026' },
          { path: 'stage', label: 'Stage', before: 'Qualified', after: 'Proposal' },
          {
            path: 'mirror',
            label: 'Mirror',
            before: null,
            after: 'Birch expansion',
            relations: { before: [], after: [{ collection: dealsSlug, id: linked.id }] },
          },
        ],
      },
    ]);
  });

  it('shows an identical write as unchanged, with no fields', async () => {
    const deal = await createDeal({ stage: 'proposal' });

    const { result, parts } = await update({
      collection: dealsSlug,
      id: deal.id,
      data: { stage: 'proposal' },
    });

    expect(result.docs).toEqual([{ id: deal.id, status: 'unchanged', changed: {} }]);
    expect(parts).toMatchObject([{ status: 'unchanged', fields: [] }]);
  });

  it('shows a cleared field as empty after, and a group field by its path', async () => {
    const deal = await createDeal({ note: 'Call Tuesday', terms: { months: 12 } });

    const { result, parts } = await update({
      collection: dealsSlug,
      id: deal.id,
      data: { note: null, terms: { months: 24 } },
    });

    expect(result.docs[0].changed).toEqual({ note: null, 'terms.months': 24 });
    expect(parts[0]?.fields).toEqual([
      { path: 'note', label: 'Note', before: 'Call Tuesday', after: null },
      { path: 'terms.months', label: 'Terms › Months', before: '12', after: '24' },
    ]);
  });

  it('keeps a mixed batch: one saved, one failed with its error message', async () => {
    const open = await createDeal({ title: 'Harbor renewal', stage: 'qualified' });
    const locked = await createDeal({ title: 'Aspen renewal', stage: 'qualified', locked: true });

    const { result, parts } = await update({
      collection: dealsSlug,
      where: { stage: { equals: 'qualified' } },
      data: { stage: 'proposal' },
    });

    expect(result.docs).toEqual([{ id: open.id, status: 'saved', changed: { stage: 'proposal' } }]);
    expect(result.errors).toEqual([{ id: locked.id, message: 'This deal is locked.' }]);
    expect(parts.map((part) => [part?.title, part?.status, part?.message])).toEqual([
      ['Harbor renewal', 'saved', undefined],
      [String(locked.id), 'failed', 'This deal is locked.'],
    ]);
  });

  it('reaches no changes when the whole call is refused', async () => {
    const deal = await createDeal({ stage: 'qualified' });
    const viewer = await createUser('viewer', 'frogs');

    await expect(
      updateDeals.execute(
        { collection: dealsSlug, id: deal.id, data: { stage: 'proposal' } },
        await ctx(viewer),
      ),
    ).rejects.toThrow();
  });

  it('leaves out a record an app hook writes during the call', async () => {
    const linked = await createDeal({ title: 'Linked' });
    const deal = await createDeal({ mirror: linked.id });

    const { changes } = await update({ collection: dealsSlug, id: deal.id, data: { note: 'Hi' } });

    const mirrored = await booted.frogbot.findByID({
      collection: dealsSlug,
      id: linked.id,
      overrideAccess: true,
    });

    expect(mirrored.note).toBe('Mirrored from Harbor renewal');
    expect(changes.map(({ id }) => id)).toEqual([deal.id]);
  });

  it('shows each call its own change when two calls set the same field', async () => {
    const deal = await createDeal({ closeDate: '2026-12-16T12:00:00.000Z' });
    const input = (day: number) => ({
      collection: dealsSlug,
      id: deal.id,
      data: { closeDate: `2026-12-${day}T12:00:00.000Z` },
    });

    const first = await update(input(17));
    const second = await update(input(18));

    expect([first.parts[0]?.fields, second.parts[0]?.fields]).toEqual([
      [{ path: 'closeDate', label: 'Close Date', before: 'Dec 16, 2026', after: 'Dec 17, 2026' }],
      [{ path: 'closeDate', label: 'Close Date', before: 'Dec 17, 2026', after: 'Dec 18, 2026' }],
    ]);
  });

  it('marks a saved draft as a draft', async () => {
    const live = await booted.frogbot.create({
      collection: postsSlug,
      data: { title: 'Live', _status: 'published' },
      overrideAccess: true,
    });

    const callCtx = await ctx(editor);
    const input = { collection: postsSlug, id: live.id, data: { title: 'Live, edited' } };
    const result = await updatePosts.execute(input, callCtx);
    const [change] = await updatePosts.changes!(result, callCtx, input);

    expect(result.docs).toEqual([
      {
        id: live.id,
        status: 'draft',
        changed: { title: 'Live, edited', _status: 'draft' },
      },
    ]);
    expect(await toolChangeData({ ctx: callCtx, toolCallId: 'call-1', change })).toMatchObject({
      status: 'draft',
      title: 'Live, edited',
      fields: [
        { path: 'title', before: 'Live', after: 'Live, edited' },
        { path: '_status', before: 'Published', after: 'Draft' },
      ],
    });
  });

  it('drops hidden, password and unreadable fields a custom tool passes, from the part and the model', async () => {
    const viewer = await createUser('viewer', 'frogs');
    const change: ToolChange = {
      collection: dealsSlug,
      id: 7,
      status: 'saved',
      before: {
        title: 'Birch',
        internal: 'old secret',
        password: 'a',
        hash: 'x',
        amount: 1,
        note: 'a',
      },
      after: {
        title: 'Birch',
        internal: 'new secret',
        password: 'b',
        hash: 'y',
        amount: 2,
        note: 'b',
      },
    };

    const part = await toolChangeData({ ctx: await ctx(viewer), toolCallId: 'call-1', change });

    expect(part?.fields).toEqual([{ path: 'note', label: 'Note', before: 'a', after: 'b' }]);
    expect(JSON.stringify(part)).not.toMatch(/secret|amount|hash|password/);

    const deal = await createDeal({ internal: 'kept out', amount: 5 });
    const { result } = await update({
      collection: dealsSlug,
      id: deal.id,
      data: { internal: 'still out', amount: 6 },
    });

    expect(result.docs[0].changed).toEqual({ amount: 6 });
    expect(JSON.stringify(result)).not.toMatch(/still out|kept out|title/);
  });

  describe('a reopened chat', () => {
    async function stored(deal: RecordDeal, as: RecordUser) {
      const { parts } = await update(
        { collection: dealsSlug, id: deal.id, data: { stage: 'proposal', amount: 9 } },
        as,
      );

      const chat = await booted.frogbot.create({
        collection: 'chats',
        data: { user: as.id, title: 'Deals' },
        overrideAccess: true,
      });

      return booted.frogbot.create({
        collection: 'messages',
        data: {
          id: `message-${deal.id}`,
          chat: chat.id,
          role: 'assistant',
          parts: parts.map((data) => ({
            type: 'data-record-change' as const,
            id: 'change-1',
            data,
          })),
        },
        overrideAccess: true,
      });
    }

    async function reopen(message: { id: number | string }, as: RecordUser) {
      const { parts } = await booted.frogbot.findByID({
        collection: 'messages',
        id: message.id,
        user: { ...as, collection: usersSlug },
        overrideAccess: false,
      });

      return (parts as { data: unknown }[]).map(({ data }) => data);
    }

    it('shows a field the viewer can no longer read as denied, without its values', async () => {
      const deal = await createDeal({ stage: 'qualified', amount: 1 });
      const message = await stored(deal, editor);

      expect((await reopen(message, editor))[0]).toMatchObject({
        fields: [
          { path: 'stage', before: 'Qualified', after: 'Proposal' },
          { path: 'amount', before: '1', after: '9' },
        ],
      });

      await booted.frogbot.update({
        collection: usersSlug,
        id: editor.id,
        data: { role: 'viewer' },
        overrideAccess: true,
      });

      expect((await reopen(message, { ...editor, role: 'viewer' }))[0]).toMatchObject({
        status: 'saved',
        fields: [
          { path: 'stage', before: 'Qualified', after: 'Proposal' },
          { path: 'amount', label: 'Amount', denied: true },
        ],
      });
    });

    it('shows a record the viewer can no longer read as unavailable, with no title or values', async () => {
      const deal = await createDeal({ stage: 'qualified' });
      const message = await stored(deal, editor);

      await booted.frogbot.update({
        collection: dealsSlug,
        id: deal.id,
        data: { team: 'toads' },
        overrideAccess: true,
      });

      const [data] = await reopen(message, editor);

      expect(data).toEqual({
        toolCallId: 'call-1',
        collection: dealsSlug,
        id: deal.id,
        title: String(deal.id),
        status: 'saved',
        unavailable: true,
        fields: [],
      });
    });

    it('returns the parts as stored to a trusted read', async () => {
      const deal = await createDeal({ stage: 'qualified' });
      const message = await stored(deal, editor);
      const req = toPayloadRequest((await ctx(null)).req);

      const raw = await booted.frogbot.findByID({
        collection: 'messages',
        id: message.id,
        overrideAccess: true,
      });

      expect(raw.parts).toEqual(message.parts);
      expect(await viewableParts(req, [{ type: 'text', text: 'Hi' }])).toEqual([
        { type: 'text', text: 'Hi' },
      ]);
    });
  });
});
