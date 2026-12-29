import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { hookedPagesSlug, pagesSlug, sectionsSlug, type SuiteSlug } from './shared.js';
import { createTwinTrees } from './tree.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const editsPerRun = 60;
const seeds = [1, 2];

function seededRandom(seed: number) {
  let state = seed;

  return (below: number) => {
    state = (state + 0x6d2b79f5) | 0;

    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);

    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;

    return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
  };
}

describe('nested docs', () => {
  let booted: BootedFrogBot;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname);
  });

  afterAll(async () => {
    await booted.shutdown();
  });

  afterEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
  });

  const plant = async (suite: SuiteSlug) => {
    const twins = createTwinTrees(booted.frogbot, suite);
    const published = suite === sectionsSlug ? { _status: 'published' } : {};

    for (const [seq, under] of [null, 0, 0, 1, 1, 3].entries()) {
      await twins.create({
        seq,
        under,
        data: { title: `Page ${seq}`, slug: `page-${seq}`, ...published },
      });
    }

    return twins;
  };

  const expectTwins = async ({ readTwins }: ReturnType<typeof createTwinTrees>, edit?: unknown) => {
    const { always, frogbot } = await readTwins();

    expect(frogbot, JSON.stringify(edit)).toEqual(always);
  };

  it.each([pagesSlug, sectionsSlug] as const)(
    'saves nothing below when a %s edit leaves their breadcrumbs as they are',
    async (suite) => {
      const twins = await plant(suite);
      const publish = suite === sectionsSlug ? { _status: 'published' } : {};

      await twins.save({ seq: 0, data: { body: 'first', ...publish } });

      const updates = await twins.countUpdates(suite, () =>
        twins.save({ seq: 0, data: { body: 'second', ...publish } }),
      );

      expect(updates).toBe(1);

      const renamed = await twins.countUpdates(suite, () =>
        twins.save({ seq: 0, data: { slug: 'renamed', title: 'Renamed', ...publish } }),
      );

      expect(renamed).toBe(6);

      await expectTwins(twins);
    },
  );

  it('updates the pages below when a title that changed in a draft is published', async () => {
    const twins = await plant(sectionsSlug);

    await twins.save({ seq: 0, draft: true, data: { title: 'New title' } });
    await twins.save({ seq: 0, autosave: true, draft: true, data: { title: 'Newer title' } });

    expect(await twins.readTrail(5)).toBe('Page 0 / Page 1 / Page 3 / Page 5');

    await twins.save({ seq: 0, data: { _status: 'published' } });

    expect(await twins.readTrail(5)).toBe('Newer title / Page 1 / Page 3 / Page 5');

    await expectTwins(twins);
  });

  it('updates the pages below when only another field the label reads changed', async () => {
    const twins = await plant(sectionsSlug);

    await twins.save({ seq: 1, data: { _status: 'published', badge: 'beta' } });

    expect(await twins.readTrail(5)).toBe('Page 0 / Page 1 beta / Page 3 / Page 5');

    await expectTwins(twins);
  });

  it('updates each locale of the pages below when the page is saved in it', async () => {
    const twins = await plant(sectionsSlug);

    for (const seq of [0, 1, 3]) {
      await twins.save({ seq, locale: 'de', data: { _status: 'published' } });
    }

    await twins.save({ seq: 0, locale: 'de', data: { _status: 'published', title: 'Seite 0' } });
    await twins.save({ seq: 0, data: { _status: 'published', badge: 'beta' } });

    expect(await twins.readTrail(3)).toBe('Page 0 beta / Page 1 / Page 3');
    expect(await twins.readTrail(3, { locale: 'de' })).toBe('Seite 0 / Page 1 / Page 3');

    await twins.save({ seq: 0, locale: 'de', data: { _status: 'published', body: 'typo' } });

    expect(await twins.readTrail(3, { locale: 'de' })).toBe('Seite 0 beta / Page 1 / Page 3');

    await expectTwins(twins);
  });

  it('fills in a locale the pages below have no breadcrumbs in yet', async () => {
    const twins = await plant(sectionsSlug);

    expect(await twins.readTrail(1, { draft: true, locale: 'de' })).toBe('');

    await twins.save({ seq: 0, locale: 'de', data: { _status: 'published', body: 'typo' } });

    expect(await twins.readTrail(1, { draft: true, locale: 'de' })).toBe('Page 0 / Page 1');

    await expectTwins(twins);
  });

  it('updates a draft that was moved below the renamed page', async () => {
    const twins = await plant(sectionsSlug);

    await twins.save({ seq: 5, draft: true, under: 2, data: {} });
    await twins.save({ seq: 2, data: { _status: 'published', title: 'Renamed' } });

    expect(await twins.readTrail(5, { draft: true })).toBe('Page 0 / Renamed / Page 5');
    expect(await twins.readTrail(5)).toBe('Page 0 / Page 1 / Page 3 / Page 5');

    await expectTwins(twins);
  });

  it('keeps a moved draft when the page it left is saved without a change its trail shows', async () => {
    const twins = await plant(sectionsSlug);

    await twins.save({ seq: 5, draft: true, under: 2, data: {} });
    await twins.save({ seq: 3, data: { _status: 'published', body: 'typo' } });

    expect(await twins.readTrail(5, { draft: true })).toBe('Page 0 / Page 2 / Page 5');
  });

  it('finishes a rename that an invalid page below had stopped', async () => {
    const twins = await plant(pagesSlug);

    await twins.writeBehind(1, { code: 'invalid' });

    const rename = await twins.save({ seq: 0, data: { title: 'Renamed' } });

    expect(rename[0]).toContain('One or more children are invalid');

    await twins.writeBehind(1, { code: 'valid' });
    await twins.save({ seq: 0, data: { body: 'typo' } });

    expect(await twins.readTrail(5)).toBe(`${await twins.readTrail(0)} / Page 1 / Page 3 / Page 5`);

    await expectTwins(twins);
  });

  it("still runs the collection's own hooks on every page below", async () => {
    const save = (data: Record<string, unknown>) =>
      booted.frogbot.create({ collection: hookedPagesSlug, data, overrideAccess: true });

    const root = await save({ title: 'Root', badge: 'old' });
    const middle = await save({ title: 'Middle', parent: root.id });
    const leaf = await save({ title: 'Leaf', parent: middle.id });

    await booted.frogbot.update({
      collection: hookedPagesSlug,
      id: root.id,
      data: { badge: 'new' },
      overrideAccess: true,
    });

    const saved = await booted.frogbot.findByID({
      collection: hookedPagesSlug,
      id: leaf.id,
      overrideAccess: true,
    });

    expect(saved).toMatchObject({ badge: 'new' });
  });

  it.each(seeds)('stores the same breadcrumbs as saving every page below, run %i', async (seed) => {
    const random = seededRandom(seed);

    for (const suite of [pagesSlug, sectionsSlug] as const) {
      const twins = await plant(suite);
      const status = suite === sectionsSlug ? { _status: 'published' } : {};
      const drafts = suite === sectionsSlug ? 1 : 0;

      for (let index = 0; index < editsPerRun; index++) {
        const under = await twins.readParents();
        const seq = random(under.length);
        const body = `edit ${index}`;

        const isBelow = (page: number, ancestor: number): boolean =>
          page === ancestor || (under[page] !== null && isBelow(under[page], ancestor));

        const target = random(under.length);
        const parent = isBelow(target, seq) ? null : target;

        const fields = [
          {},
          { title: `Title ${index}` },
          { slug: `slug-${index}` },
          { badge: `badge ${index}` },
          { title: `Title ${index}`, slug: `slug-${index}` },
        ][random(5)];

        const save = {
          seq,
          locale: random(3) === 0 ? ('de' as const) : ('en' as const),
          data: { body, ...fields },
        };

        const publish = { ...save, data: { ...save.data, ...status } };

        const edits = {
          autosave: [drafts, () => twins.save({ ...save, autosave: true, draft: true })],
          create: [
            under.length < 14 ? 1 : 0,
            () => twins.create({ ...publish, seq: under.length, under: target }),
          ],
          draft: [drafts, () => twins.save({ ...save, draft: true })],
          move: [1, () => twins.save({ ...publish, under: parent })],
          publish: [3, () => twins.save(publish)],
          restore: [drafts, () => twins.restoreFirst(seq)],
          unpublish: [drafts, () => twins.save({ seq, data: { body, _status: 'draft' } })],
          writeBehind: [1, () => twins.writeBehind(seq, { slug: `slug-${index}` })],
        } satisfies Record<string, [number, () => Promise<unknown>]>;

        const names = Object.entries(edits).flatMap(([name, [weight]]) =>
          Array.from({ length: weight }, () => name as keyof typeof edits),
        );

        const name = names[random(names.length)];
        const outcomes = await edits[name][1]();

        expect(outcomes[0], name).toBe(outcomes[1]);

        await expectTwins(twins, { index, name, parent, outcomes, ...save });
      }
    }
  });
});
