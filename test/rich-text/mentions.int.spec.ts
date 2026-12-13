import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { type MentionData, mentionsOf } from '@frogbotai/richtext-lexical';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import type { RichTextArticle } from './frogbot-types.js';
import { articlesSlug, restrictedNotesSlug, usersSlug } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type Chip = MentionData;

function notes(...chips: Chip[]): RichTextArticle['notes'] {
  const value: unknown = {
    root: {
      children: [
        {
          children: chips.map((chip) => ({ ...chip, type: 'mention', version: 1 })),
          direction: 'ltr',
          format: '',
          indent: 0,
          textFormat: 0,
          type: 'paragraph',
          version: 1,
        },
      ],
      direction: 'ltr',
      format: '',
      indent: 0,
      type: 'root',
      version: 1,
    },
  };

  return value as RichTextArticle['notes'];
}

const content = {
  root: {
    children: [
      {
        children: [
          {
            detail: 0,
            format: 0,
            mode: 'normal',
            style: '',
            text: 'Body',
            type: 'text',
            version: 1,
          },
        ],
        direction: 'ltr',
        format: '',
        indent: 0,
        textFormat: 0,
        type: 'paragraph',
        version: 1,
      },
    ],
    direction: 'ltr',
    format: '',
    indent: 0,
    type: 'root',
    version: 1,
  },
} as RichTextArticle['content'];

function chips(doc: { notes?: unknown }) {
  return mentionsOf(doc.notes).map(({ chipId, label, value }) => ({ chipId, label, value }));
}

describe('mention chips [sqlite]', () => {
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

  async function stored(id: number | string) {
    return (
      (await booted.frogbot.db.findOne<{ id: number | string; notes: unknown }>({
        collection: articlesSlug,
        where: { id: { equals: id } },
      })) ?? {}
    );
  }

  async function seed() {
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

    return { note, sam };
  }

  it('fills a missing chip id on save and keeps the ones it has', async () => {
    const { note, sam } = await seed();

    const article = await booted.frogbot.create({
      collection: articlesSlug,
      data: {
        content,
        notes: notes(
          { label: 'Sam', relationTo: usersSlug, value: sam.id },
          { chipId: 'kept', label: 'Lumen Labs', relationTo: restrictedNotesSlug, value: note.id },
          { label: 'Sam', relationTo: usersSlug, value: sam.id },
        ),
        title: 'Ids',
      },
      overrideAccess: true,
    });

    const [first, kept, third] = mentionsOf(article.notes);

    expect(first.chipId).toMatch(/^[0-9a-f-]{36}$/);
    expect(kept.chipId).toBe('kept');
    expect(third.chipId).toMatch(/^[0-9a-f-]{36}$/);
    expect(third.chipId).not.toBe(first.chipId);

    const reread = await booted.frogbot.findByID({
      collection: articlesSlug,
      depth: 0,
      id: article.id,
      overrideAccess: true,
    });

    expect(mentionsOf(reread.notes).map(({ chipId }) => chipId)).toEqual([
      first.chipId,
      'kept',
      third.chipId,
    ]);
  });

  it('shows current names to readers and no name for a record the reader cannot read, at any depth', async () => {
    const { note, sam } = await seed();

    const article = await booted.frogbot.create({
      collection: articlesSlug,
      data: {
        content,
        notes: notes(
          { chipId: 'u', label: 'Old name', relationTo: usersSlug, value: sam.id },
          { chipId: 'n', label: 'Stale title', relationTo: restrictedNotesSlug, value: note.id },
          { chipId: 'a', kind: 'agent', label: 'Assistant', value: 'assistant' },
        ),
        title: 'Access',
      },
      overrideAccess: true,
    });

    const req = await booted.frogbot.createRequest({ user: { ...sam, collection: usersSlug } });

    for (const depth of [0, 2]) {
      const signedIn = await booted.frogbot.findByID({
        collection: articlesSlug,
        depth,
        id: article.id,
        overrideAccess: false,
        req,
      });

      expect(chips(signedIn)).toEqual([
        { chipId: 'u', label: 'sam@example.com', value: sam.id },
        { chipId: 'n', label: 'Lumen Labs', value: note.id },
        { chipId: 'a', label: 'Assistant', value: 'assistant' },
      ]);

      const anonymous = await booted.frogbot.findByID({
        collection: articlesSlug,
        depth,
        id: article.id,
        overrideAccess: false,
      });

      expect(chips(anonymous)).toEqual([
        { chipId: 'u', label: 'sam@example.com', value: sam.id },
        { chipId: 'n', label: '', value: note.id },
        { chipId: 'a', label: 'Assistant', value: 'assistant' },
      ]);
    }

    const { docs } = await booted.frogbot.find({
      collection: articlesSlug,
      depth: 0,
      overrideAccess: false,
      where: { id: { equals: article.id } },
    });

    expect(JSON.stringify(docs[0].notes)).not.toContain('Lumen Labs');
    expect(JSON.stringify(docs[0].notes)).not.toContain('Stale title');
  });

  it('keeps the stored name when someone who saw "No access" saves', async () => {
    const { note } = await seed();

    const article = await booted.frogbot.create({
      collection: articlesSlug,
      data: {
        content,
        notes: notes({
          chipId: 'n',
          label: 'Lumen Labs',
          relationTo: restrictedNotesSlug,
          value: note.id,
        }),
        title: 'Refill',
      },
      overrideAccess: true,
    });

    const seen = await booted.frogbot.findByID({
      collection: articlesSlug,
      id: article.id,
      overrideAccess: false,
    });

    expect(chips(seen)).toEqual([{ chipId: 'n', label: '', value: note.id }]);

    await booted.frogbot.update({
      collection: articlesSlug,
      data: { notes: seen.notes, title: 'Refill 2' },
      id: article.id,
      overrideAccess: false,
    });

    expect(chips(await stored(article.id))).toEqual([
      { chipId: 'n', label: 'Lumen Labs', value: note.id },
    ]);
  });

  it('never fills in the name of a record the writer cannot read', async () => {
    const { note } = await seed();

    const probe = await booted.frogbot.create({
      collection: articlesSlug,
      data: {
        content,
        notes: notes({ chipId: 'x', label: '', relationTo: restrictedNotesSlug, value: note.id }),
        title: 'Probe',
      },
      overrideAccess: false,
    });

    expect(chips(await stored(probe.id))).toEqual([{ chipId: 'x', label: '', value: note.id }]);

    const { totalDocs } = await booted.frogbot.find({
      collection: articlesSlug,
      overrideAccess: false,
      where: { and: [{ id: { equals: probe.id } }, { notes: { like: 'Lumen Labs' } }] },
    });

    expect(totalDocs).toBe(0);
  });

  it('keeps the stored name of a chip whose record was deleted', async () => {
    const { note } = await seed();

    const article = await booted.frogbot.create({
      collection: articlesSlug,
      data: {
        content,
        notes: notes({
          chipId: 'n',
          label: 'Lumen Labs',
          relationTo: restrictedNotesSlug,
          value: note.id,
        }),
        title: 'Deleted',
      },
      overrideAccess: true,
    });

    await booted.frogbot.delete({
      collection: restrictedNotesSlug,
      id: note.id,
      overrideAccess: true,
    });

    const read = await booted.frogbot.findByID({
      collection: articlesSlug,
      id: article.id,
      overrideAccess: true,
    });

    await booted.frogbot.update({
      collection: articlesSlug,
      data: { notes: read.notes, title: 'Deleted 2' },
      id: article.id,
      overrideAccess: true,
    });

    expect(chips(await stored(article.id))).toEqual([
      { chipId: 'n', label: 'Lumen Labs', value: note.id },
    ]);
  });

  it('names chips from the default locale when read with every locale', async () => {
    const { note, sam } = await seed();

    const article = await booted.frogbot.create({
      collection: articlesSlug,
      data: {
        content,
        notes: notes({
          chipId: 'n',
          label: 'Old',
          relationTo: restrictedNotesSlug,
          value: note.id,
        }),
        title: 'Locales',
      },
      overrideAccess: true,
    });

    const req = await booted.frogbot.createRequest({ user: { ...sam, collection: usersSlug } });
    const read = (await booted.frogbot.findByID({
      collection: articlesSlug,
      id: article.id,
      locale: 'all',
      overrideAccess: false,
      req,
    })) as { notes?: unknown };

    expect(chips(read)).toEqual([{ chipId: 'n', label: 'Lumen Labs', value: note.id }]);
  });

  it('does not carry a stored name onto a chip retargeted to another record', async () => {
    const { note, sam } = await seed();

    const article = await booted.frogbot.create({
      collection: articlesSlug,
      data: {
        content,
        notes: notes({
          chipId: 'n',
          label: 'Lumen Labs',
          relationTo: restrictedNotesSlug,
          value: note.id,
        }),
        title: 'Retarget',
      },
      overrideAccess: true,
    });

    await booted.frogbot.update({
      collection: articlesSlug,
      data: { notes: notes({ chipId: 'n', label: '', relationTo: usersSlug, value: sam.id }) },
      id: article.id,
      overrideAccess: false,
    });

    const after = await stored(article.id);

    expect(chips(after)).toEqual([{ chipId: 'n', label: '', value: sam.id }]);
  });

  it('accepts agent chips without the mentions plugin, and rejects targets the field does not list', async () => {
    const { sam } = await seed();

    const create = (chip: Chip) =>
      booted.frogbot.create({
        collection: articlesSlug,
        data: { content, notes: notes(chip), title: 'Validation' },
        overrideAccess: true,
      });

    await expect(
      create({ kind: 'agent', label: 'Assistant', value: 'assistant' }),
    ).resolves.toMatchObject({ title: 'Validation' });

    await expect(create({ kind: 'agent', label: 'Other', value: 'other' })).rejects.toThrow();
    await expect(
      create({ label: 'Article', relationTo: articlesSlug, value: sam.id }),
    ).rejects.toThrow();
    await expect(create({ label: 'Nobody', relationTo: usersSlug, value: '' })).rejects.toThrow();
  });
});
