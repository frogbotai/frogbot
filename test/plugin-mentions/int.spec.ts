import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Where } from 'frogbot';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type Id = number | string;

type Doc = Record<string, unknown> & { id: Id };

type Row = Doc & {
  agent?: null | string;
  chipId: string;
  comment?: Id | null;
  excerpt?: null | string;
  fieldPath: string;
  key?: string;
  locale?: null | string;
  removed?: boolean;
  source: { relationTo: string; value: Id };
  target?: null | { relationTo: string; value: Id };
  trashed?: boolean;
};

type Chip = { chipId?: string; kind?: 'agent'; label: string; relationTo?: string; value: Id };

const text = (value: string) => ({
  detail: 0,
  format: 0,
  mode: 'normal',
  style: '',
  text: value,
  type: 'text',
  version: 1,
});

const chip = (relationTo: string, value: Id, label: string, chipId = randomUUID()): Chip => ({
  chipId,
  label,
  relationTo,
  value,
});

const paragraph = (...parts: (Chip | string)[]) => ({
  children: parts.map((part) =>
    typeof part === 'string' ? text(part) : { ...part, type: 'mention', version: 1 },
  ),
  direction: null,
  format: '',
  indent: 0,
  textFormat: 0,
  type: 'paragraph',
  version: 1,
});

function rich(...paragraphs: ReturnType<typeof paragraph>[]) {
  return {
    root: {
      children: paragraphs,
      direction: null,
      format: '',
      indent: 0,
      type: 'root',
      version: 1,
    },
  };
}

function idOf(value: unknown): string {
  if (value && typeof value === 'object') {
    const ref = value as { id?: unknown; value?: unknown };

    return idOf(ref.id ?? ref.value);
  }

  return String(value);
}

describe('mentions plugin', () => {
  let booted: BootedFrogBot;
  const users: Record<string, { headers: Record<string, string>; id: Id }> = {};

  beforeAll(async () => {
    booted = await bootFrogBot(dirname);
  });

  afterAll(async () => {
    await booted.shutdown();
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');

    for (const name of ['ana', 'sam', 'blocked']) {
      const credentials = { email: `${name}@frogbot.local`, password: `${name}-password` };
      const created = await booted.restClient.post<{ doc: Doc }>('/api/users', {
        ...credentials,
        name,
      });

      const login = await booted.restClient.post<{ token: string }>(
        '/api/users/login',
        credentials,
      );

      users[name] = {
        headers: { Authorization: `JWT ${login.body.token}` },
        id: created.body.doc.id,
      };
    }
  });

  async function rows(where: Where = {}): Promise<Row[]> {
    const { docs } = await booted.frogbot.find({
      collection: 'mentions',
      depth: 0,
      overrideAccess: true,
      pagination: false,
      sort: 'createdAt',
      where,
    });

    return docs as unknown as Row[];
  }

  async function notifications(user: string): Promise<Doc[]> {
    const { docs } = await booted.frogbot.find({
      collection: 'notifications',
      depth: 0,
      overrideAccess: true,
      pagination: false,
      where: { user: { equals: users[user].id } },
    });

    return docs;
  }

  async function company(name: string): Promise<Doc> {
    return booted.frogbot.create({
      collection: 'companies',
      data: { name },
      overrideAccess: true,
    });
  }

  async function save(
    as: string,
    collection: string,
    data: Record<string, unknown>,
    id?: Id,
    query = '',
  ): Promise<Doc> {
    const response = id
      ? await booted.restClient.patch<{ doc: Doc; errors?: unknown }>(
          `/api/${collection}/${id}${query}`,
          data,
          { headers: users[as].headers },
        )
      : await booted.restClient.post<{ doc: Doc; errors?: unknown }>(
          `/api/${collection}${query}`,
          data,
          { headers: users[as].headers },
        );

    expect(response.status, JSON.stringify(response.body)).toBeLessThan(300);

    return response.body.doc;
  }

  async function runBackfill() {
    const started = await booted.restClient.post<{ job: Id }>(
      '/api/mentions/backfill',
      {},
      {
        headers: users.ana.headers,
      },
    );

    expect(started.status).toBe(202);

    await expect
      .poll(async () => {
        const job = await booted.payload
          .findByID({
            collection: 'payload-jobs',
            disableErrors: true,
            id: started.body.job,
            overrideAccess: true,
          })
          .catch(() => null);

        return !job || Boolean(job.completedAt) || Boolean(job.hasError);
      })
      .toBe(true);
  }

  async function mentionedIn(as: string, collection: string, id: Id): Promise<Row[]> {
    const response = await booted.restClient.get<{ mentionedIn?: { docs: Row[] } }>(
      `/api/${collection}/${id}?depth=1`,
      { headers: users[as].headers },
    );

    return response.body.mentionedIn?.docs ?? [];
  }

  it('writes one row per chip, two for two chips naming one record, with the paragraph as excerpt', async () => {
    const lumen = await company('Lumen Labs');
    const deal = await save('ana', 'deals', {
      _status: 'published',
      name: 'Renewal',
      notes: rich(
        paragraph('Call ', chip('companies', lumen.id, 'Lumen Labs'), ' about pricing'),
        paragraph(
          'Again ',
          chip('companies', lumen.id, 'Lumen Labs'),
          ' and ',
          chip('users', users.sam.id, 'sam'),
        ),
      ),
    });

    const saved = await rows({ 'source.value': { equals: deal.id } });

    expect(saved).toHaveLength(3);
    expect(saved.map((row) => row.fieldPath)).toEqual(['notes', 'notes', 'notes']);
    expect(saved[0].excerpt).toBe('Call @… about pricing');
    expect(saved[0].source).toEqual({ relationTo: 'deals', value: deal.id });
    expect(idOf(saved[0].createdBy)).toBe(String(users.ana.id));

    const listed = await mentionedIn('ana', 'companies', lumen.id);

    expect(listed).toHaveLength(2);
  });

  it('skips drafts and autosaves, and indexes on publish', async () => {
    const lumen = await company('Lumen');
    const notes = rich(paragraph(chip('companies', lumen.id, 'Lumen')));
    const draft = await save('ana', 'deals', { name: 'Draft', notes }, undefined, '?draft=true');

    await save('ana', 'deals', { notes }, draft.id, '?draft=true&autosave=true');

    expect(await rows()).toHaveLength(0);

    await save('ana', 'deals', { _status: 'published', notes }, draft.id);

    expect(await rows()).toHaveLength(1);
  });

  it('fires a chip once: re-saves and a pasted chip id stay silent', async () => {
    const notes = rich(paragraph('Hi ', chip('users', users.sam.id, 'sam')));
    const deal = await save('ana', 'deals', { _status: 'published', name: 'A', notes });

    await save('ana', 'deals', { _status: 'published', notes }, deal.id);
    await save('ana', 'deals', { _status: 'published', name: 'B', notes });

    expect(await rows()).toHaveLength(2);
    expect(await notifications('sam')).toHaveLength(1);
  });

  it('hides a removed chip and shows it again, silently, when its id comes back', async () => {
    const lumen = await company('Lumen');
    const lumenChip = chip('companies', lumen.id, 'Lumen');
    const deal = await save('ana', 'deals', {
      _status: 'published',
      name: 'A',
      notes: rich(paragraph(lumenChip)),
    });

    await save('ana', 'deals', { _status: 'published', notes: rich(paragraph('gone')) }, deal.id);

    expect(await mentionedIn('ana', 'companies', lumen.id)).toHaveLength(0);
    expect((await rows())[0].removed).toBe(true);

    await save(
      'ana',
      'deals',
      { _status: 'published', notes: rich(paragraph(lumenChip)) },
      deal.id,
    );

    expect(await mentionedIn('ana', 'companies', lumen.id)).toHaveLength(1);
    expect(await rows()).toHaveLength(1);
  });

  it('keeps the rows of fields and locales a save did not write', async () => {
    const lumen = await company('Lumen');
    const deal = await save('ana', 'deals', {
      _status: 'published',
      name: 'A',
      notes: rich(paragraph(chip('companies', lumen.id, 'Lumen'))),
      summary: rich(paragraph('en ', chip('companies', lumen.id, 'Lumen'))),
    });

    await save('ana', 'deals', { _status: 'published', name: 'Renamed' }, deal.id);

    await save(
      'ana',
      'deals',
      {
        _status: 'published',
        summary: rich(paragraph('es ', chip('companies', lumen.id, 'Lumen'))),
      },
      deal.id,
      '?locale=es',
    );

    const saved = await rows();

    expect(
      saved.filter((row) => !row.removed).map((row) => [row.fieldPath, row.locale ?? null]),
    ).toEqual([
      ['notes', null],
      ['summary', 'en'],
      ['summary', 'es'],
    ]);
  });

  it('indexes blocks, stores no excerpt for a field with its own read access, and ignores fields without the feature', async () => {
    const lumen = await company('Lumen');
    const deal = await save('ana', 'deals', {
      _status: 'published',
      name: 'A',
      plain: rich(paragraph(chip('companies', lumen.id, 'Lumen'))),
      secret: rich(paragraph('private ', chip('companies', lumen.id, 'Lumen'))),
      sections: [
        { blockType: 'text', body: rich(paragraph(chip('companies', lumen.id, 'Lumen'))) },
      ],
    });

    const saved = await rows({ 'source.value': { equals: deal.id } });

    expect(saved.map((row) => [row.fieldPath, row.excerpt ?? ''])).toEqual(
      expect.arrayContaining([
        ['secret', ''],
        ['sections.0.body', '@…'],
      ]),
    );
    expect(saved).toHaveLength(2);
  });

  it('stores an agent chip as an agent row', async () => {
    const deal = await save('ana', 'deals', {
      _status: 'published',
      name: 'A',
      notes: rich(
        paragraph({ chipId: randomUUID(), kind: 'agent', label: 'Assistant', value: 'assistant' }),
      ),
    });

    expect((await rows({ 'source.value': { equals: deal.id } })).map((row) => row.agent)).toEqual([
      'assistant',
    ]);
  });

  it('deletes rows with the source or the target, and hides them while the source is trashed', async () => {
    const lumen = await company('Lumen');
    const acme = await company('Acme');
    const deal = await save('ana', 'deals', {
      _status: 'published',
      name: 'A',
      notes: rich(
        paragraph(chip('companies', lumen.id, 'Lumen'), chip('companies', acme.id, 'Acme')),
      ),
    });

    await booted.frogbot.delete({ collection: 'companies', id: acme.id, overrideAccess: true });

    expect(await rows()).toHaveLength(1);

    const trashed = await booted.restClient.patch(
      `/api/deals/${deal.id}`,
      { deletedAt: new Date().toISOString() },
      {
        headers: users.ana.headers,
      },
    );

    expect(trashed.status).toBe(200);

    expect(await mentionedIn('ana', 'companies', lumen.id)).toHaveLength(0);

    const restored = await booted.restClient.patch(
      `/api/deals/${deal.id}?trash=true`,
      { deletedAt: null },
      {
        headers: users.ana.headers,
      },
    );

    expect(restored.status).toBe(200);

    expect(await mentionedIn('ana', 'companies', lumen.id)).toHaveLength(1);

    await booted.frogbot.delete({
      collection: 'deals',
      id: deal.id,
      overrideAccess: true,
      trash: true,
    });

    expect(await rows()).toHaveLength(0);
  });

  it('lists only rows from records the viewer may read, with no count of the rest', async () => {
    const lumen = await company('Lumen');

    await save('ana', 'deals', {
      _status: 'published',
      name: 'Deal',
      notes: rich(paragraph(chip('companies', lumen.id, 'Lumen'))),
    });

    await save('ana', 'notes', {
      body: rich(paragraph(chip('companies', lumen.id, 'Lumen'))),
      owner: users.ana.id,
      title: "Ana's note",
    });

    await save('sam', 'notes', {
      body: rich(paragraph(chip('companies', lumen.id, 'Lumen'))),
      owner: users.sam.id,
      title: "Sam's note",
    });

    const sources = async (as: string) =>
      (await mentionedIn(as, 'companies', lumen.id)).map((row) => row.source.relationTo).sort();

    expect(await sources('ana')).toEqual(['deals', 'notes']);
    expect(await sources('blocked')).toEqual([]);

    const response = await booted.restClient.get<{
      mentionedIn?: { docs: Row[]; hasNextPage?: boolean };
    }>(`/api/companies/${lumen.id}?depth=0`, { headers: users.blocked.headers });

    expect(response.body.mentionedIn?.hasNextPage ?? false).toBe(false);
  });

  it('links a comment mention to the commented record, and leaves its notification to comments', async () => {
    const lumen = await company('Lumen');
    const deal = await save('ana', 'deals', { _status: 'published', name: 'Deal' });
    const comment = await save('ana', 'comments', {
      body: rich(
        paragraph(
          chip('companies', lumen.id, 'Lumen'),
          ' and ',
          chip('users', users.sam.id, 'sam'),
        ),
      ),
      collection: 'deals',
      documentId: String(deal.id),
    });

    const saved = await rows({ comment: { equals: comment.id } });

    expect(saved).toHaveLength(2);
    expect(saved[0].source).toEqual({ relationTo: 'deals', value: deal.id });
    expect(await notifications('sam')).toHaveLength(1);

    await booted.restClient.delete(`/api/comments/${comment.id}`, { headers: users.ana.headers });

    expect(await rows()).toHaveLength(0);
  });

  it("notifies a mentioned person who can read the record, and tells the author who couldn't", async () => {
    await save('ana', 'deals', {
      _status: 'published',
      name: 'Renewal',
      notes: rich(
        paragraph(
          chip('users', users.sam.id, 'sam'),
          chip('users', users.blocked.id, 'blocked'),
          chip('users', users.ana.id, 'ana'),
        ),
      ),
    });

    const sam = await notifications('sam');

    expect(sam.map((item) => item.title)).toEqual(['ana mentioned you in Renewal']);
    expect(await notifications('blocked')).toHaveLength(0);
    expect((await notifications('ana')).map((item) => item.title)).toEqual([
      "blocked wasn't notified: no access to this deal",
    ]);
  });

  it('treats the first id given to a chip saved before chip ids as old', async () => {
    const task = await booted.frogbot.create({
      collection: 'tasks',
      data: { title: 'Old' },
      overrideAccess: true,
    });

    const legacy = rich(paragraph({ label: 'sam', relationTo: 'users', value: users.sam.id }));

    await booted.payload.db.updateOne({ collection: 'tasks', data: { body: legacy }, id: task.id });
    await save('ana', 'tasks', { body: legacy, title: 'Old, edited' }, task.id);

    expect(await rows()).toHaveLength(1);
    expect(await notifications('sam')).toHaveLength(0);
  });

  it('backfills existing content without notifying anyone', async () => {
    const lumen = await company('Lumen');
    const deal = await save('ana', 'deals', {
      _status: 'published',
      name: 'A',
      notes: rich(
        paragraph(chip('companies', lumen.id, 'Lumen'), chip('users', users.sam.id, 'sam')),
      ),
    });

    await booted.frogbot.delete({
      collection: 'mentions',
      overrideAccess: true,
      where: { id: { exists: true } },
    });

    await booted.frogbot.delete({
      collection: 'notifications',
      overrideAccess: true,
      where: { id: { exists: true } },
    });

    await runBackfill();

    expect((await rows({ 'source.value': { equals: deal.id } })).length).toBe(2);
    expect(await notifications('sam')).toHaveLength(0);
  });

  it('backfills chips saved before chips had ids', async () => {
    const task = await booted.frogbot.create({
      collection: 'tasks',
      data: { title: 'Old' },
      overrideAccess: true,
    });

    const legacy = rich(
      paragraph('Ping ', { label: 'sam', relationTo: 'users', value: users.sam.id }),
    );

    await booted.payload.db.updateOne({ collection: 'tasks', data: { body: legacy }, id: task.id });
    await runBackfill();

    expect(await rows()).toHaveLength(1);

    await save('ana', 'tasks', { body: legacy, title: 'Old, edited' }, task.id);

    expect((await rows()).filter((row) => !row.removed)).toHaveLength(1);
    expect(await notifications('sam')).toHaveLength(0);
  });

  it("leaves a locale's rows alone when another locale falls back to its text", async () => {
    const lumen = await company('Lumen');
    const deal = await save('ana', 'deals', {
      _status: 'published',
      name: 'A',
      summary: rich(paragraph('en ', chip('companies', lumen.id, 'Lumen'))),
    });

    await save('ana', 'deals', { _status: 'published', summary: null }, deal.id, '?locale=es');

    expect((await rows()).map((row) => [row.locale, row.removed])).toEqual([['en', false]]);

    await save(
      'ana',
      'deals',
      { _status: 'published', summary: rich(paragraph('en, no chip')) },
      deal.id,
      '?locale=en',
    );

    expect(await mentionedIn('ana', 'companies', lumen.id)).toHaveLength(0);
  });

  it("tells a comment's author who wasn't notified for lack of access", async () => {
    const deal = await save('ana', 'deals', { _status: 'published', name: 'Deal' });

    await save('ana', 'comments', {
      body: rich(paragraph(chip('users', users.blocked.id, 'blocked'))),
      collection: 'deals',
      documentId: String(deal.id),
    });

    expect((await notifications('ana')).map((item) => item.title)).toEqual([
      "blocked wasn't notified: no access to this deal",
    ]);
    expect(await notifications('blocked')).toHaveLength(0);
  });

  async function deal(name: string): Promise<Doc> {
    return booted.frogbot.create({
      collection: 'deals',
      data: { _status: 'published', name },
      overrideAccess: true,
    });
  }

  async function readMentions(as: string): Promise<Row[]> {
    const response = await booted.restClient.get<{ docs: Row[] }>(
      '/api/mentions?depth=0&limit=100',
      { headers: users[as].headers },
    );

    expect(response.status).toBe(200);

    return response.body.docs;
  }

  it("hides the name of a mentioned record from a row reader who can't read that record", async () => {
    const secret = await deal('Secret Merger');

    await save('ana', 'tasks', {
      body: rich(paragraph('Prep for ', chip('deals', secret.id, 'Secret Merger'))),
      title: 'Prep',
    });

    const visible = await readMentions('blocked');

    expect(visible).toHaveLength(1);
    expect(visible[0].excerpt).toBe('Prep for @…');
  });

  it("does not reveal an unreadable record's name to a writer who saves an empty chip for it", async () => {
    const secret = await deal('Secret Merger');

    await save('blocked', 'tasks', {
      body: rich(paragraph(chip('deals', secret.id, ''))),
      title: 'Probe',
    });

    const visible = await readMentions('blocked');

    expect(visible).toHaveLength(1);
    expect(JSON.stringify(visible)).not.toContain('Secret Merger');
  });

  it("names no person the saver can't read in the 'wasn't notified' notice", async () => {
    await booted.frogbot.update({
      collection: 'users',
      data: { name: 'Sam Secret' },
      id: users.sam.id,
      overrideAccess: true,
    });

    await save('blocked', 'notes', {
      body: rich(paragraph(chip('users', users.sam.id, ''))),
      owner: users.blocked.id,
      title: 'Probe',
    });

    const titles = (await notifications('blocked')).map((item) => item.title);

    expect(titles).toEqual(["Someone you mentioned wasn't notified: no access to this note"]);
    expect(await notifications('sam')).toHaveLength(0);
  });

  it("shows a trashed record's rows again once it is restored as a draft and published", async () => {
    const lumen = await company('Lumen');
    const notes = rich(paragraph(chip('companies', lumen.id, 'Lumen')));
    const created = await save('ana', 'deals', { _status: 'published', name: 'A', notes });

    await save('ana', 'deals', { deletedAt: new Date().toISOString() }, created.id);

    expect(await mentionedIn('ana', 'companies', lumen.id)).toHaveLength(0);

    await save('ana', 'deals', { _status: 'draft', deletedAt: null }, created.id, '?trash=true');
    await save('ana', 'deals', { _status: 'published', name: 'A', notes }, created.id);

    expect(await mentionedIn('ana', 'companies', lumen.id)).toHaveLength(1);
  });

  it('hides the rows of a published record trashed while it has a newer draft', async () => {
    const lumen = await company('Lumen');
    const notes = rich(paragraph(chip('companies', lumen.id, 'Lumen')));
    const created = await save('ana', 'deals', { _status: 'published', name: 'A', notes });

    await save('ana', 'deals', { name: 'A, edited' }, created.id, '?draft=true');
    await save('ana', 'deals', { deletedAt: new Date().toISOString() }, created.id);

    expect(await mentionedIn('ana', 'companies', lumen.id)).toHaveLength(0);
  });

  it("keeps a locale's row when its text is copied to another locale", async () => {
    const lumen = await company('Lumen');
    const summary = rich(paragraph('Pitch ', chip('companies', lumen.id, 'Lumen')));
    const created = await save('ana', 'deals', { _status: 'published', name: 'A', summary });

    await save('ana', 'deals', { _status: 'published', summary }, created.id, '?locale=es');

    const live = (await rows()).filter((row) => !row.removed);

    expect(live.map((row) => row.locale).sort()).toEqual(['en', 'es']);
  });

  it("keeps a trashed record's comment mentions hidden when the backfill indexes them", async () => {
    const lumen = await company('Lumen');
    const created = await save('ana', 'deals', { _status: 'published', name: 'Deal' });

    await save('ana', 'comments', {
      body: rich(paragraph(chip('companies', lumen.id, 'Lumen'))),
      collection: 'deals',
      documentId: String(created.id),
    });

    await booted.frogbot.delete({
      collection: 'mentions',
      overrideAccess: true,
      where: { id: { exists: true } },
    });

    await save('ana', 'deals', { deletedAt: new Date().toISOString() }, created.id);
    await runBackfill();

    expect(await rows()).toHaveLength(1);
    expect(await mentionedIn('ana', 'companies', lumen.id)).toHaveLength(0);
  });

  it('starts the backfill only for users who may update and delete mentions', async () => {
    const started = await booted.restClient.post(
      '/api/mentions/backfill',
      {},
      { headers: users.sam.headers },
    );

    expect(started.status).toBe(403);
  });

  it('refuses a backfill while another is queued, and keeps one row per chip', async () => {
    const lumen = await company('Lumen');

    await save('ana', 'deals', {
      _status: 'published',
      name: 'A',
      notes: rich(paragraph(chip('companies', lumen.id, 'Lumen'))),
    });

    await booted.frogbot.delete({
      collection: 'mentions',
      overrideAccess: true,
      where: { id: { exists: true } },
    });

    const queued = await booted.frogbot.jobs.queue({
      input: {},
      overrideAccess: true,
      task: 'mentionsBackfill',
    });

    const refused = await booted.restClient.post(
      '/api/mentions/backfill',
      {},
      { headers: users.ana.headers },
    );

    expect(refused.status).toBe(409);

    await booted.frogbot.jobs.runByID({ id: queued.id, overrideAccess: true });

    expect(await rows()).toHaveLength(1);

    const [row] = await rows();

    await expect(
      booted.frogbot.create({
        collection: 'mentions',
        data: {
          chipId: row.chipId,
          fieldPath: row.fieldPath,
          key: row.key,
          locale: row.locale,
          source: row.source,
          target: row.target,
        },
        overrideAccess: true,
      }),
    ).rejects.toThrow();

    await runBackfill();

    expect(await rows()).toHaveLength(1);
  });

  it('refuses writes to the mentions collection through the API', async () => {
    const created = await booted.restClient.post(
      '/api/mentions',
      { chipId: 'x', fieldPath: 'notes' },
      {
        headers: users.ana.headers,
      },
    );

    expect(created.status).toBe(403);
  });
});
