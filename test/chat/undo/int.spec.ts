import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ToolCtx } from 'frogbot';
import { undoChange } from 'frogbot/test';
import type { RecordChange } from 'frogbot/tools';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed/index.js';
import { dealTools } from './config.js';
import type { UndoAccount, UndoDeal, UndoUser } from './frogbot-types.js';
import {
  accountsSlug,
  agentSlug,
  chatsSlug,
  databasePath,
  dealsSlug,
  messagesSlug,
  switches,
  usersSlug,
} from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const password = 'frogbot-int-password';
const updateRecords = dealTools[7];

type User = UndoUser;

type Deal = UndoDeal | UndoAccount;

type DealSlug = typeof dealsSlug | typeof accountsSlug;

type Output = {
  docs: Record<string, unknown>[];
  errors: unknown[];
  changes?: RecordChange[];
  fixed?: { field: string; label?: string }[];
};

describe('undo an agent edit', () => {
  let booted: BootedFrogBot;
  let editor: User;
  let viewer: User;
  let chatId: number;
  let calls = 0;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'chat-undo');
  });

  let restoreTransactions: (() => void) | undefined;

  afterEach(() => {
    restoreTransactions?.();
    restoreTransactions = undefined;
  });

  function withoutTransactions() {
    const db = booted.payload.db as { beginTransaction: unknown };
    const beginTransaction = db.beginTransaction;

    db.beginTransaction = () => Promise.resolve(null);

    restoreTransactions = () => {
      db.beginTransaction = beginTransaction;
    };
  }

  afterAll(async () => {
    await booted?.shutdown();
    await rm(databasePath, { force: true });
  });

  beforeEach(async () => {
    Object.assign(switches, {
      failHook: false,
      failValidation: false,
      hideAmount: false,
      lockStage: false,
      readOwner: undefined,
    });

    await clearAndSeed(booted.frogbot, 'empty');
    editor = await createUser('editor@undo.test', 'editor');
    viewer = await createUser('viewer@undo.test', 'viewer');
    chatId = await createChat(editor);
  });

  function createUser(email: string, role: User['role']): Promise<User> {
    return booted.frogbot.create({
      collection: usersSlug,
      data: { email, password, role },
      overrideAccess: true,
    });
  }

  async function createChat(user: User): Promise<number> {
    const chat = await booted.frogbot.create({
      collection: chatsSlug,
      data: { user: user.id, agent: agentSlug },
      overrideAccess: true,
    });

    return chat.id;
  }

  async function request(user: User | null, locale?: string) {
    return booted.frogbot.createRequest({
      ...(user ? { user: { ...user, collection: usersSlug } } : {}),
      ...(locale ? { locale } : {}),
    });
  }

  function createDeal(collection: DealSlug = dealsSlug): Promise<Deal> {
    return booted.frogbot.create({
      collection,
      data: {
        title: 'Harbor renewal',
        closeDate: '2026-12-16T00:00:00.000Z',
        stage: 'qualified',
        amount: 40000,
      },
      overrideAccess: true,
    });
  }

  function readDeal(id: Deal['id'], collection: DealSlug = dealsSlug): Promise<Deal> {
    return booted.frogbot.findByID({
      collection,
      id,
      draft: collection === dealsSlug,
      depth: 0,
      overrideAccess: true,
    });
  }

  function readSummary(id: Deal['id'], locale: 'en' | 'es') {
    return booted.frogbot
      .findByID({
        collection: dealsSlug,
        id,
        draft: true,
        depth: 0,
        locale,
        fallbackLocale: 'none',
        overrideAccess: true,
      })
      .then(({ summary }) => summary ?? null);
  }

  async function versionCount(id: Deal['id']): Promise<number> {
    const found = await booted.frogbot.findVersions({
      collection: dealsSlug,
      where: { parent: { equals: id } },
      limit: 0,
      overrideAccess: true,
    });

    return found.totalDocs;
  }

  function saveDeal(
    id: Deal['id'],
    data: Record<string, unknown>,
    collection: DealSlug = dealsSlug,
  ) {
    return booted.frogbot.update({
      collection,
      id,
      data,
      draft: collection === dealsSlug,
      overrideAccess: true,
    });
  }

  async function agentEdits(
    input: Record<string, unknown>,
    options: { chat?: number; user?: User; locale?: string } = {},
  ): Promise<{ messageId: string; output: Output }> {
    calls += 1;

    const toolCallId = `call-${calls}`;
    const chat = options.chat ?? chatId;
    const ctx: ToolCtx = {
      req: await request(options.user ?? editor, options.locale),
      agent: { slug: agentSlug, runId: 'run-1', chatId: chat, toolCallId },
      overrideAccess: false,
    };

    const output = (await updateRecords.execute(input as never, ctx)) as Output;
    const messageId = `assistant-${calls}`;

    await booted.frogbot.create({
      collection: messagesSlug,
      data: {
        id: messageId,
        chat,
        role: 'assistant',
        version: 0,
        parts: [
          {
            type: 'tool-update_records',
            toolCallId,
            state: 'output-available',
            input,
            output,
          },
        ],
      },
      overrideAccess: true,
    });

    return { messageId, output };
  }

  function changeOf(output: Output, field: string): RecordChange {
    const change = output.changes?.find((candidate) => candidate.field === field);

    if (!change) throw new Error(`No change for ${field}.`);

    return change;
  }

  async function storedChange(messageId: string, changeId: string): Promise<RecordChange> {
    const message = await booted.frogbot.findByID({
      collection: messagesSlug,
      id: messageId,
      depth: 0,
      overrideAccess: true,
    });

    const part = (message.parts as Array<{ output: Output }>)[0];

    return part.output.changes!.find(({ id }) => id === changeId)!;
  }

  async function signIn(user: User): Promise<Record<string, string>> {
    const login = await booted.restClient.post<{ token: string }>(`/api/${usersSlug}/login`, {
      email: user.email,
      password,
    });

    return { Authorization: `JWT ${login.body.token}` };
  }

  async function postUndo(body: unknown, headers: Record<string, string>) {
    const response = await fetch(`${booted.baseUrl}/api/frogbot/chat/undo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });

    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  }

  async function undo(messageId: string, change: RecordChange, user: User = editor) {
    return undoChange({ req: await request(user), chatId, messageId, changeId: change.id });
  }

  function editDealDate(id: Deal['id']) {
    return agentEdits({
      collection: dealsSlug,
      id,
      data: { closeDate: '2026-12-18T00:00:00.000Z', stage: 'proposal' },
    });
  }

  describe('the changes update_records returns', () => {
    it('returns one signed, undoable change per changed plain field, with the old value', async () => {
      const deal = await createDeal();
      const { output } = await editDealDate(deal.id);

      expect(output.changes).toHaveLength(2);
      expect(changeOf(output, 'closeDate')).toMatchObject({
        collection: dealsSlug,
        recordId: deal.id,
        old: '2026-12-16T00:00:00.000Z',
        new: '2026-12-18T00:00:00.000Z',
        state: 'undoable',
        signature: expect.stringMatching(/^[0-9a-f]{64}$/),
      });
      expect(changeOf(output, 'stage')).toMatchObject({ old: 'qualified', new: 'proposal' });
    });

    it('names the field and the options it changed between, for the chat row', async () => {
      const deal = await createDeal();
      const { output } = await editDealDate(deal.id);

      expect(changeOf(output, 'closeDate')).toMatchObject({ label: 'Expected close' });
      expect(changeOf(output, 'closeDate')).not.toHaveProperty('oldLabel');
      expect(changeOf(output, 'stage')).toMatchObject({
        label: 'Stage',
        oldLabel: 'Qualified',
        newLabel: 'Proposal',
      });
    });

    it('lists the other fields it changed as fixed, leaving out unchanged ones', async () => {
      const deal = await createDeal();
      const { output } = await agentEdits({
        collection: dealsSlug,
        id: deal.id,
        data: {
          stage: 'proposal',
          closeDate: '2026-12-16T00:00:00.000Z',
          contact: { name: 'Maya' },
        },
      });

      expect(output.changes?.map(({ field }) => field)).toEqual(['stage']);
      expect(output.fixed).toEqual([{ field: 'contact', label: 'Contact' }]);
    });

    it('returns changes on a collection without drafts too', async () => {
      const account = await createDeal(accountsSlug);
      const { output } = await agentEdits({
        collection: accountsSlug,
        id: account.id,
        data: { stage: 'won' },
      });

      expect(changeOf(output, 'stage')).toMatchObject({ old: 'qualified', new: 'won' });
    });

    it('returns none for a published save, a where edit, or structured and unchanged fields', async () => {
      const deal = await createDeal();
      const published = await agentEdits({
        collection: dealsSlug,
        id: deal.id,
        data: { stage: 'won', _status: 'published' },
      });

      const bulk = await agentEdits({
        collection: dealsSlug,
        where: { title: { equals: 'Harbor renewal' } },
        data: { stage: 'proposal' },
      });

      const structured = await agentEdits({
        collection: dealsSlug,
        id: deal.id,
        data: { tags: ['hot'], contact: { name: 'Maya' }, amount: 40000 },
      });

      expect(published.output.changes).toBeUndefined();
      expect(bulk.output.changes).toBeUndefined();
      expect(structured.output.changes).toBeUndefined();
    });

    it('returns none outside a chat tool call', async () => {
      const deal = await createDeal();
      const output = (await updateRecords.execute(
        { collection: dealsSlug, id: deal.id, data: { stage: 'proposal' } },
        {
          req: await request(editor),
          agent: { slug: agentSlug, runId: 'run-1' },
          overrideAccess: false,
        },
      )) as Output;

      expect(output.changes).toBeUndefined();
    });
  });

  describe('undoChange', () => {
    it('restores only that field, keeps the stage and a later note, and marks the change undone', async () => {
      const deal = await createDeal();
      const { messageId, output } = await editDealDate(deal.id);

      await saveDeal(deal.id, { notes: 'Call Maya on Monday.' });

      const result = await undo(messageId, changeOf(output, 'closeDate'));

      expect(result.change.state).toBe('undone');
      expect(await readDeal(deal.id)).toMatchObject({
        closeDate: '2026-12-16T00:00:00.000Z',
        stage: 'proposal',
        notes: 'Call Maya on Monday.',
        _status: 'draft',
      });
      expect((await storedChange(messageId, changeOf(output, 'closeDate').id)).state).toBe(
        'undone',
      );
      expect((await storedChange(messageId, changeOf(output, 'stage').id)).state).toBe('undoable');
    });

    it('saves a draft and never publishes', async () => {
      const deal = await createDeal();

      await saveDeal(deal.id, { _status: 'published' });

      const { messageId, output } = await editDealDate(deal.id);

      await undo(messageId, changeOf(output, 'stage'));

      const live = await booted.frogbot.findByID({
        collection: dealsSlug,
        id: deal.id,
        depth: 0,
        overrideAccess: true,
      });

      expect(live).toMatchObject({ stage: 'qualified', _status: 'published' });
      expect(await readDeal(deal.id)).toMatchObject({
        stage: 'qualified',
        closeDate: '2026-12-18T00:00:00.000Z',
        _status: 'draft',
      });
    });

    it('undoes a change on a collection without drafts', async () => {
      const account = await createDeal(accountsSlug);
      const { messageId, output } = await agentEdits({
        collection: accountsSlug,
        id: account.id,
        data: { stage: 'won' },
      });

      await undo(messageId, changeOf(output, 'stage'));

      expect((await readDeal(account.id, accountsSlug)).stage).toBe('qualified');
    });

    it('writes nothing and names the current value when someone changed the field since', async () => {
      const deal = await createDeal();
      const { messageId, output } = await editDealDate(deal.id);
      const change = changeOf(output, 'closeDate');

      await saveDeal(deal.id, { closeDate: '2026-12-21T00:00:00.000Z' });

      await expect(undo(messageId, change)).rejects.toMatchObject({
        code: 'chat.undo-conflict',
        data: { field: 'closeDate', reason: 'changed', current: '2026-12-21T00:00:00.000Z' },
      });
      expect((await readDeal(deal.id)).closeDate).toBe('2026-12-21T00:00:00.000Z');
      expect((await storedChange(messageId, change.id)).state).toBe('undoable');
    });

    it('names the option a changed select holds now by its label', async () => {
      const deal = await createDeal();
      const { messageId, output } = await editDealDate(deal.id);

      await saveDeal(deal.id, { stage: 'won' });

      await expect(undo(messageId, changeOf(output, 'stage'))).rejects.toMatchObject({
        code: 'chat.undo-conflict',
        data: { field: 'stage', reason: 'changed', current: 'won', currentLabel: 'Won' },
      });
    });

    it('is a conflict when the record was deleted', async () => {
      const deal = await createDeal();
      const { messageId, output } = await editDealDate(deal.id);

      await booted.frogbot.delete({ collection: dealsSlug, id: deal.id, overrideAccess: true });

      await expect(undo(messageId, changeOf(output, 'stage'))).rejects.toMatchObject({
        code: 'chat.undo-conflict',
        data: { reason: 'deleted' },
      });
    });

    it("is unreadable, not deleted, when the record exists but the user can't read it", async () => {
      const deal = await createDeal();
      const { messageId, output } = await agentEdits({
        collection: dealsSlug,
        id: deal.id,
        data: { stage: 'won' },
      });

      switches.readOwner = 'maya';

      await expect(undo(messageId, changeOf(output, 'stage'))).rejects.toMatchObject({
        code: 'chat.undo-conflict',
        data: { reason: 'unreadable' },
      });

      switches.readOwner = undefined;

      expect((await readDeal(deal.id)).stage).toBe('won');
    });

    it('is a conflict when the field can no longer be read', async () => {
      const deal = await createDeal();
      const { messageId, output } = await agentEdits({
        collection: dealsSlug,
        id: deal.id,
        data: { amount: 45000 },
      });

      switches.hideAmount = true;

      await expect(undo(messageId, changeOf(output, 'amount'))).rejects.toMatchObject({
        code: 'chat.undo-conflict',
        data: { reason: 'unreadable' },
      });

      switches.hideAmount = false;

      expect((await readDeal(deal.id)).amount).toBe(45000);
    });

    it('reverses once: a second click returns undone and writes nothing', async () => {
      const deal = await createDeal();
      const { messageId, output } = await editDealDate(deal.id);
      const change = changeOf(output, 'stage');

      await undo(messageId, change);
      await saveDeal(deal.id, { notes: 'later' });

      const before = await readDeal(deal.id);
      const again = await undo(messageId, change);

      expect(again.change.state).toBe('undone');
      expect((await readDeal(deal.id)).updatedAt).toBe(before.updatedAt);
    });

    it("restores an empty localized value as empty, not as the fallback locale's text", async () => {
      const deal = await createDeal();

      await saveDeal(deal.id, { summary: 'Renewal for Harbor' });

      const { messageId, output } = await agentEdits(
        { collection: dealsSlug, id: deal.id, data: { summary: 'Renovación de Harbor' } },
        { locale: 'es' },
      );

      const change = changeOf(output, 'summary');

      expect(change).toMatchObject({ locale: 'es', old: null, new: 'Renovación de Harbor' });

      await undo(messageId, change);

      expect(await readSummary(deal.id, 'es')).toBeNull();
      expect(await readSummary(deal.id, 'en')).toBe('Renewal for Harbor');
    });

    it("returns a change when a localized edit equals the fallback locale's value", async () => {
      const deal = await createDeal();

      await saveDeal(deal.id, { summary: 'Renewal for Harbor' });

      const { output } = await agentEdits(
        { collection: dealsSlug, id: deal.id, data: { summary: 'Renewal for Harbor' } },
        { locale: 'es' },
      );

      expect(await readSummary(deal.id, 'es')).toBe('Renewal for Harbor');
      expect(changeOf(output, 'summary')).toMatchObject({ locale: 'es', old: null });
    });

    it('writes once when two requests arrive together and the database has no transactions', async () => {
      withoutTransactions();

      for (let round = 0; round < 10; round++) {
        const deal = await createDeal();
        const { messageId, output } = await agentEdits({
          collection: dealsSlug,
          id: deal.id,
          data: { stage: 'won' },
        });

        const change = changeOf(output, 'stage');
        const count = await versionCount(deal.id);

        const results = await Promise.all([undo(messageId, change), undo(messageId, change)]);

        expect(results.map(({ change: { state } }) => state)).toEqual(['undone', 'undone']);
        expect((await readDeal(deal.id)).stage).toBe('qualified');
        expect(await versionCount(deal.id), `round ${round}`).toBe(count + 1);
      }
    });

    it('leaves the change undoable when the write fails and the database has no transactions', async () => {
      const deal = await createDeal();
      const { messageId, output } = await agentEdits({
        collection: dealsSlug,
        id: deal.id,
        data: { amount: 45000 },
      });

      const change = changeOf(output, 'amount');

      withoutTransactions();
      switches.failHook = true;

      await expect(undo(messageId, change)).rejects.toThrow('The deal hook refused this save.');

      expect((await readDeal(deal.id)).amount).toBe(45000);
      expect((await storedChange(messageId, change.id)).state).toBe('undoable');
    });

    it('reverses once when two requests arrive together', async () => {
      const deal = await createDeal();
      const { messageId, output } = await editDealDate(deal.id);
      const change = changeOf(output, 'stage');
      const versions = async () =>
        (
          await booted.frogbot.findVersions({
            collection: dealsSlug,
            where: { parent: { equals: deal.id } },
            limit: 0,
            overrideAccess: true,
          })
        ).totalDocs;

      const count = await versions();

      const results = await Promise.all([undo(messageId, change), undo(messageId, change)]);

      expect(results.map(({ change: { state } }) => state)).toEqual(['undone', 'undone']);
      expect(await versions()).toBe(count + 1);
      expect((await readDeal(deal.id)).stage).toBe('qualified');
    });

    it('marks both changes undone when two fields of one message are undone together', async () => {
      const deal = await createDeal();
      const { messageId, output } = await editDealDate(deal.id);
      const date = changeOf(output, 'closeDate');
      const stage = changeOf(output, 'stage');

      await Promise.all([undo(messageId, date), undo(messageId, stage)]);

      expect(await readDeal(deal.id)).toMatchObject({
        closeDate: '2026-12-16T00:00:00.000Z',
        stage: 'qualified',
      });
      expect((await storedChange(messageId, date.id)).state).toBe('undone');
      expect((await storedChange(messageId, stage.id)).state).toBe('undone');
      expect((await undo(messageId, date)).change.state).toBe('undone');
    });

    it('refuses, and leaves the change undoable, when the user may not update the field', async () => {
      const deal = await createDeal();
      const { messageId, output } = await editDealDate(deal.id);
      const change = changeOf(output, 'stage');

      switches.lockStage = true;

      await expect(undo(messageId, change)).rejects.toMatchObject({
        code: 'chat.undo-refused',
        status: 422,
      });

      switches.lockStage = false;

      expect((await readDeal(deal.id)).stage).toBe('proposal');
      expect((await storedChange(messageId, change.id)).state).toBe('undoable');
    });

    it('leaves the change undoable and returns the error when a hook rejects it', async () => {
      const deal = await createDeal();
      const { messageId, output } = await agentEdits({
        collection: dealsSlug,
        id: deal.id,
        data: { amount: 45000 },
      });

      const change = changeOf(output, 'amount');

      switches.failHook = true;

      await expect(undo(messageId, change)).rejects.toThrow('The deal hook refused this save.');

      switches.failHook = false;

      expect((await readDeal(deal.id)).amount).toBe(45000);
      expect((await storedChange(messageId, change.id)).state).toBe('undoable');

      await undo(messageId, change);

      expect((await readDeal(deal.id)).amount).toBe(40000);
    });

    it('runs validation where a save would, and leaves the change undoable when it fails', async () => {
      const account = await createDeal(accountsSlug);
      const { messageId, output } = await agentEdits({
        collection: accountsSlug,
        id: account.id,
        data: { amount: 45000 },
      });

      const change = changeOf(output, 'amount');

      switches.failValidation = true;

      await expect(undo(messageId, change)).rejects.toMatchObject({ name: 'ValidationError' });

      switches.failValidation = false;

      expect((await readDeal(account.id, accountsSlug)).amount).toBe(45000);
      expect((await storedChange(messageId, change.id)).state).toBe('undoable');
    });

    it('refuses a user who may not update the record, and leaves the change undoable', async () => {
      const deal = await createDeal();
      const viewerChat = await createChat(viewer);
      const { messageId, output } = await editDealDate(deal.id).then(() =>
        agentEdits(
          { collection: dealsSlug, id: deal.id, data: { stage: 'won' } },
          { chat: viewerChat },
        ),
      );

      const change = changeOf(output, 'stage');

      await expect(
        undoChange({
          req: await request(viewer),
          chatId: viewerChat,
          messageId,
          changeId: change.id,
        }),
      ).rejects.toMatchObject({ status: 403 });
      expect((await readDeal(deal.id)).stage).toBe('won');
      expect((await storedChange(messageId, change.id)).state).toBe('undoable');
    });

    it("refuses a user who can't write the chat", async () => {
      const deal = await createDeal();
      const { messageId, output } = await editDealDate(deal.id);

      await expect(undo(messageId, changeOf(output, 'stage'), viewer)).rejects.toMatchObject({
        status: 404,
      });
      expect((await readDeal(deal.id)).stage).toBe('proposal');
    });

    it('refuses an edited change, or one moved to another chat', async () => {
      const deal = await createDeal();
      const { messageId, output } = await editDealDate(deal.id);
      const change = changeOf(output, 'stage');
      const message = await booted.frogbot.findByID({
        collection: messagesSlug,
        id: messageId,
        depth: 0,
        overrideAccess: true,
      });

      const forged = { ...change, old: 'won' };

      await booted.frogbot.update({
        collection: messagesSlug,
        id: messageId,
        data: {
          parts: message.parts.map(
            (part) => ({ ...part, output: { ...output, changes: [forged] } }) as typeof part,
          ),
        },
        overrideAccess: true,
      });

      await expect(undo(messageId, change)).rejects.toMatchObject({ code: 'chat.undo-forged' });

      const other = await agentEdits(
        { collection: dealsSlug, id: deal.id, data: { stage: 'won' } },
        { chat: await createChat(editor) },
      );

      await booted.frogbot.update({
        collection: messagesSlug,
        id: other.messageId,
        data: { chat: chatId },
        overrideAccess: true,
      });

      await expect(undo(other.messageId, changeOf(other.output, 'stage'))).rejects.toMatchObject({
        code: 'chat.undo-forged',
      });
      expect((await readDeal(deal.id)).stage).toBe('won');
    });

    it('says a change is no longer available when its message is gone', async () => {
      const deal = await createDeal();
      const { messageId, output } = await editDealDate(deal.id);

      await booted.frogbot.delete({
        collection: messagesSlug,
        id: messageId,
        overrideAccess: true,
      });

      await expect(undo(messageId, changeOf(output, 'stage'))).rejects.toMatchObject({
        code: 'chat.undo-unavailable',
      });
    });

    it('writes one audit entry for the undo', async () => {
      const deal = await createDeal();
      const { messageId, output } = await editDealDate(deal.id);
      const entries = async () =>
        (
          await booted.frogbot.find({
            collection: 'audit-logs',
            where: { documentId: { equals: String(deal.id) } },
            limit: 0,
            overrideAccess: true,
          })
        ).totalDocs;

      await vi.waitFor(async () => expect(await entries()).toBe(2));
      await undo(messageId, changeOf(output, 'stage'));
      await vi.waitFor(async () => expect(await entries()).toBe(3));
    });
  });

  describe('POST /frogbot/chat/undo', () => {
    it('undoes a change for the signed-in user', async () => {
      const deal = await createDeal();
      const { messageId, output } = await editDealDate(deal.id);
      const change = changeOf(output, 'closeDate');

      const response = await postUndo(
        { chatId, messageId, changeId: change.id },
        await signIn(editor),
      );

      expect(response).toMatchObject({
        status: 200,
        body: { change: { id: change.id, state: 'undone' } },
      });
      expect((await readDeal(deal.id)).closeDate).toBe('2026-12-16T00:00:00.000Z');
    });

    it('answers a conflict with 409 and its catalog code', async () => {
      const deal = await createDeal();
      const { messageId, output } = await editDealDate(deal.id);

      await saveDeal(deal.id, { stage: 'won' });

      const response = await postUndo(
        { chatId, messageId, changeId: changeOf(output, 'stage').id },
        await signIn(editor),
      );

      expect(response.status).toBe(409);
      expect(JSON.stringify(response.body)).toContain('chat.undo-conflict');
    });

    it('refuses a missing id or no sign-in', async () => {
      expect((await postUndo({ chatId, messageId: 'x' }, await signIn(editor))).status).toBe(400);
      expect((await postUndo({ chatId, messageId: 'x', changeId: 'y' }, {})).status).toBe(401);
    });
  });
});
