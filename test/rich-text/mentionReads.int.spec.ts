import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import { chips, content, linkTo, notes } from './chips.js';
import { articlesSlug, restrictedNotesSlug, usersSlug } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

function within<T>(read: Promise<T>): Promise<T> {
  return Promise.race([
    read,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('read did not finish in 10s')), 10_000),
    ),
  ]);
}

describe('reading mention chips [sqlite]', () => {
  let booted: BootedFrogBot;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname);
  });

  afterAll(async () => {
    await booted.shutdown();
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
  });

  async function article(title: string) {
    return booted.frogbot.create({
      collection: articlesSlug,
      data: { content, title },
      overrideAccess: true,
    });
  }

  async function setNotes(id: number | string, value: unknown) {
    await booted.frogbot.db.updateOne({ collection: articlesSlug, data: { notes: value }, id });
  }

  async function stored(id: number | string) {
    return (
      (await booted.frogbot.db.findOne<{ id: number | string; notes: unknown }>({
        collection: articlesSlug,
        where: { id: { equals: id } },
      })) ?? {}
    );
  }

  it('reads a record that mentions itself, and two records that mention each other', async () => {
    const self = await article('Self');
    const a = await article('A');
    const b = await article('B');

    await setNotes(
      self.id,
      notes({ chipId: 's', label: 'Self', relationTo: articlesSlug, value: self.id }),
    );

    await setNotes(
      a.id,
      notes({ chipId: 'ab', label: 'B', relationTo: articlesSlug, value: b.id }),
    );

    await setNotes(
      b.id,
      notes({ chipId: 'ba', label: 'A', relationTo: articlesSlug, value: a.id }),
    );

    const read = (id: number | string) =>
      within(
        booted.frogbot.findByID({ collection: articlesSlug, depth: 0, id, overrideAccess: false }),
      );

    expect(chips(await read(self.id))).toEqual([{ chipId: 's', label: 'Self', value: self.id }]);
    expect(chips(await read(a.id))).toEqual([{ chipId: 'ab', label: 'B', value: b.id }]);
    expect(chips(await read(b.id))).toEqual([{ chipId: 'ba', label: 'A', value: a.id }]);
  }, 30_000);

  it('reads a record that mentions the same record as one it links to', async () => {
    const [lumen, linked] = [await article('Lumen Labs'), await article('Linked')];
    const lumenChip = { chipId: 'l', label: 'Old', relationTo: articlesSlug, value: lumen.id };

    await setNotes(linked.id, notes(lumenChip));

    const doc = await booted.frogbot.create({
      collection: articlesSlug,
      data: { content: linkTo(linked.id), notes: notes(lumenChip), title: 'Doc' },
      depth: 0,
      overrideAccess: true,
    });

    const read = await within(
      booted.frogbot.findByID({
        collection: articlesSlug,
        depth: 1,
        id: doc.id,
        overrideAccess: true,
      }),
    );

    const named = [{ chipId: 'l', label: 'Lumen Labs', value: lumen.id }];
    const [link] = read.content.root.children as unknown as { value: { notes: unknown } }[];

    expect(chips(read)).toEqual(named);
    expect(chips(link.value)).toEqual(named);
  }, 30_000);

  it('leaves a hidden name out of the HTML field rendered from the mentions', async () => {
    const sam = await booted.frogbot.create({
      collection: usersSlug,
      data: { email: 'sam@example.com', password: 'sam-password' },
      overrideAccess: true,
    });

    const note = await booted.frogbot.create({
      collection: restrictedNotesSlug,
      data: { title: 'Lumen Labs' },
      draft: false,
      overrideAccess: true,
    });

    const doc = await article('HTML');

    await setNotes(
      doc.id,
      notes(
        { chipId: 'u', label: 'sam@example.com', relationTo: usersSlug, value: sam.id },
        { chipId: 'n', label: 'Lumen Labs', relationTo: restrictedNotesSlug, value: note.id },
      ),
    );

    for (const depth of [0, 2]) {
      const anonymous = await booted.frogbot.findByID({
        collection: articlesSlug,
        depth,
        id: doc.id,
        overrideAccess: false,
      });

      expect(anonymous.notesHTML).toContain('@sam@example.com');
      expect(anonymous.notesHTML).toContain('@No access');
      expect(anonymous.notesHTML).not.toContain('Lumen Labs');
    }

    const req = await booted.frogbot.createRequest({ user: { ...sam, collection: usersSlug } });
    const signedIn = await booted.frogbot.findByID({
      collection: articlesSlug,
      id: doc.id,
      overrideAccess: false,
      req,
    });

    expect(signedIn.notesHTML).toContain('@Lumen Labs');
  });

  it('keeps the stored name of a chip saved before chip ids existed when a "No access" reader saves', async () => {
    const note = await booted.frogbot.create({
      collection: restrictedNotesSlug,
      data: { title: 'Lumen Labs' },
      draft: false,
      overrideAccess: true,
    });

    const legacy = await article('Legacy');

    await setNotes(
      legacy.id,
      notes({ label: 'Lumen Labs', relationTo: restrictedNotesSlug, value: note.id }),
    );

    const seen = await booted.frogbot.findByID({
      collection: articlesSlug,
      id: legacy.id,
      overrideAccess: false,
    });

    expect(chips(seen)).toEqual([{ chipId: undefined, label: '', value: note.id }]);

    await booted.frogbot.update({
      collection: articlesSlug,
      data: { notes: seen.notes, title: 'Legacy 2' },
      id: legacy.id,
      overrideAccess: false,
    });

    const [chip] = chips(await stored(legacy.id));

    expect(chip.label).toBe('Lumen Labs');
    expect(chip.chipId).toEqual(expect.any(String));
  });
});
