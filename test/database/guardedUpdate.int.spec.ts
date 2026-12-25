import path from 'node:path';
// eslint-disable-next-line no-restricted-syntax -- a save blocked on the lock gives no signal to wait on, so an unblocked one gets a fixed time to commit
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { getCurrentDatabaseAdapter } from '../__helpers/shared/db/dbAdapters.js';
import { dealsSlug, type Pause, tasksSlug } from './guarded-update/shared.js';

const dirname = path.join(path.dirname(fileURLToPath(import.meta.url)), 'guarded-update');

const DEC_16 = '2026-12-16T00:00:00.000Z';
const DEC_18 = '2026-12-18T00:00:00.000Z';
const DEC_21 = '2026-12-21T00:00:00.000Z';

const SETTLE_MS = 500;

type Slug = typeof dealsSlug | typeof tasksSlug;

function pause(): Pause & { open: () => void; wasReached: Promise<void> } {
  let open!: () => void;
  let reached!: () => void;
  const release = new Promise<void>((resolve) => (open = resolve));
  const wasReached = new Promise<void>((resolve) => (reached = resolve));

  return { reached, release, open, wasReached };
}

describe('update with ifUnchanged', () => {
  let booted: BootedFrogBot;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'database-guarded-update');
  });

  afterAll(async () => {
    await booted.shutdown();
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
  });

  const seed = async (collection: Slug) => {
    const { id } = await booted.frogbot.create({
      collection,
      data: { title: 'Harbor renewal', closeDate: DEC_16, stage: 'qualified', secret: 's' },
      overrideAccess: true,
    });

    await booted.frogbot.update({
      collection,
      id,
      data: { closeDate: DEC_18, stage: 'proposal' },
      draft: collection === dealsSlug,
      overrideAccess: true,
    });

    return id;
  };

  const current = (collection: Slug, id: number | string) =>
    booted.frogbot.findByID({
      collection,
      id,
      depth: 0,
      draft: collection === dealsSlug,
      overrideAccess: true,
    });

  const versions = async (id: number | string) =>
    (
      await booted.frogbot.countVersions({
        collection: dealsSlug,
        where: { parent: { equals: id } },
        overrideAccess: true,
      })
    ).totalDocs;

  describe.each([dealsSlug, tasksSlug] as const)('on %s', (collection) => {
    const draft = collection === dealsSlug;
    const versionCount = (id: number | string) => (draft ? versions(id) : Promise.resolve(0));

    it('writes when the listed fields still hold the expected values', async () => {
      const id = await seed(collection);

      const doc = await booted.frogbot.update({
        collection,
        id,
        data: { closeDate: DEC_16 },
        draft,
        overrideAccess: true,
        ifUnchanged: { closeDate: DEC_18, stage: 'proposal' },
      });

      expect(doc).toMatchObject({ closeDate: DEC_16, stage: 'proposal' });
      expect(await current(collection, id)).toMatchObject({ closeDate: DEC_16, stage: 'proposal' });
    });

    it('compares a date with the Date it was saved from, and null with a field never set', async () => {
      const id = await seed(collection);

      await booted.frogbot.update({
        collection,
        id,
        data: { closeDate: DEC_16 },
        draft,
        overrideAccess: true,
        ifUnchanged: { closeDate: new Date(DEC_18), amount: null },
      });

      expect(await current(collection, id)).toMatchObject({ closeDate: DEC_16 });
    });

    it('throws doc.conflict and writes nothing when a field holds another value', async () => {
      const id = await seed(collection);

      await booted.frogbot.update({
        collection,
        id,
        data: { closeDate: DEC_21 },
        draft,
        overrideAccess: true,
      });

      const counted = await versionCount(id);

      await expect(
        booted.frogbot.update({
          collection,
          id,
          data: { closeDate: DEC_16 },
          draft,
          overrideAccess: true,
          ifUnchanged: { closeDate: DEC_18 },
        }),
      ).rejects.toMatchObject({
        code: 'doc.conflict',
        status: 409,
        data: { field: 'closeDate', expected: DEC_18, current: DEC_21 },
      });

      expect(await current(collection, id)).toMatchObject({ closeDate: DEC_21 });
      expect(await versionCount(id)).toBe(counted);
    });

    it("treats a field the caller can't read as changed", async () => {
      const id = await seed(collection);

      await expect(
        booted.frogbot.update({
          collection,
          id,
          data: { closeDate: DEC_16 },
          draft,
          overrideAccess: false,
          ifUnchanged: { secret: 's' },
        }),
      ).rejects.toMatchObject({ code: 'doc.conflict' });

      expect(await current(collection, id)).toMatchObject({ closeDate: DEC_18 });
    });

    it("treats a field the caller can't read as changed when null is expected", async () => {
      const id = await seed(collection);

      await expect(
        booted.frogbot.update({
          collection,
          id,
          data: { closeDate: DEC_16 },
          draft,
          overrideAccess: false,
          ifUnchanged: { secret: null },
        }),
      ).rejects.toMatchObject({ code: 'doc.conflict', data: { field: 'secret' } });

      expect(await current(collection, id)).toMatchObject({ closeDate: DEC_18 });
    });

    it('passes null for a field that was never set', async () => {
      const id = await seed(collection);

      await booted.frogbot.update({
        collection,
        id,
        data: { closeDate: DEC_16 },
        draft,
        overrideAccess: false,
        ifUnchanged: { amount: null },
      });

      expect(await current(collection, id)).toMatchObject({ closeDate: DEC_16 });
    });

    it('throws not found for a missing document and creates nothing', async () => {
      const id = await seed(collection);

      await booted.frogbot.delete({ collection, id, overrideAccess: true });

      await expect(
        booted.frogbot.update({
          collection,
          id,
          data: { closeDate: DEC_16 },
          draft,
          overrideAccess: true,
          ifUnchanged: { closeDate: DEC_18 },
        }),
      ).rejects.toMatchObject({ status: 404 });

      const { totalDocs } = await booted.frogbot.count({ collection, overrideAccess: true });

      expect(totalDocs).toBe(0);
    });

    it('lets no other save commit between its check and its write', async () => {
      const id = await seed(collection);
      const held = pause();

      const guarded = booted.frogbot
        .update({
          collection,
          id,
          data: { closeDate: DEC_16 },
          draft,
          overrideAccess: true,
          context: { pause: held },
          ifUnchanged: { closeDate: DEC_18 },
        })
        .then(
          () => 'written' as const,
          (error: unknown) => error,
        );

      await held.wasReached;

      let teammateDone = false;
      const teammate = booted.frogbot
        .update({ collection, id, data: { closeDate: DEC_21 }, draft, overrideAccess: true })
        .finally(() => (teammateDone = true));

      await delay(SETTLE_MS);
      const committedDuringCheck = teammateDone;

      held.open();

      const outcome = await guarded;
      await teammate;

      expect(outcome).toEqual(
        committedDuringCheck ? expect.objectContaining({ code: 'doc.conflict' }) : 'written',
      );

      expect(await current(collection, id)).toMatchObject({ closeDate: DEC_21 });
    });
  });

  describe.runIf(getCurrentDatabaseAdapter() === 'postgres')('on postgres', () => {
    it.each([dealsSlug, tasksSlug] as const)(
      'lets a %s save whose hook saves the same document without req finish',
      async (collection) => {
        const id = await seed(collection);

        await booted.frogbot.update({
          collection,
          id,
          data: { stage: 'won' },
          draft: collection === dealsSlug,
          overrideAccess: true,
          context: { nestedSave: true },
        });

        expect(await current(collection, id)).toMatchObject({ stage: 'won' });
      },
    );
  });

  it('refuses ifUnchanged on a where update', async () => {
    await seed(tasksSlug);

    await expect(
      booted.frogbot.update({
        collection: tasksSlug,
        where: { title: { equals: 'Harbor renewal' } },
        data: { closeDate: DEC_16 },
        overrideAccess: true,
        // @ts-expect-error -- `ifUnchanged` guards one document by `id`; the types refuse it on `where`.
        ifUnchanged: { closeDate: DEC_18 },
      }),
    ).rejects.toMatchObject({ code: 'request.invalid' });
  });

  it('refuses ifUnchanged with disableTransaction', async () => {
    const id = await seed(tasksSlug);

    await expect(
      booted.frogbot.update({
        collection: tasksSlug,
        id,
        data: { closeDate: DEC_16 },
        overrideAccess: true,
        disableTransaction: true,
        ifUnchanged: { closeDate: DEC_18 },
      }),
    ).rejects.toMatchObject({ code: 'request.invalid' });
  });

  it('joins the caller transaction, so a rollback undoes the write', async () => {
    const id = await seed(tasksSlug);
    const req = await booted.frogbot.createRequest();
    const transactionID = await booted.payload.db.beginTransaction();

    expect(transactionID).not.toBeNull();

    req.transactionID = transactionID ?? undefined;

    await booted.frogbot.update({
      collection: tasksSlug,
      id,
      data: { closeDate: DEC_16 },
      overrideAccess: true,
      req,
      ifUnchanged: { closeDate: DEC_18 },
    });

    await booted.payload.db.rollbackTransaction(transactionID ?? '');

    expect(await current(tasksSlug, id)).toMatchObject({ closeDate: DEC_18 });
  });
});
