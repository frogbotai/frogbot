import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { AccessArgs, AccessResult, DocID, Where } from 'frogbot';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { type Doc, type DriveUser, file, folder, share, signUp } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const SLUGS = ['folders', 'files'] as const;

type Slug = (typeof SLUGS)[number];

describe('Drive access to one item', () => {
  let booted: BootedFrogBot;
  let people: DriveUser[];

  beforeAll(async () => {
    booted = await bootFrogBot(dirname);
    await clearAndSeed(booted.frogbot, 'empty');
    people = [];

    for (const name of ['ana', 'sam', 'lee', 'kim', 'admin']) {
      people.push(await signUp(booted, name));
    }
  });

  afterAll(async () => {
    await booted.shutdown();
  });

  const idsIn = async (collection: Slug, where: AccessResult): Promise<Set<DocID>> => {
    if (where === false) return new Set();

    const { docs } = await booted.frogbot.find({
      collection,
      ...(where === true ? {} : { where }),
      depth: 0,
      trash: true,
      pagination: false,
      overrideAccess: true,
    });

    return new Set(docs.map(({ id }) => id));
  };

  const versionsIn = async (collection: Slug, as?: DriveUser): Promise<Set<DocID>> => {
    const { docs } = await booted.frogbot.findVersions({
      collection,
      depth: 0,
      trash: true,
      pagination: false,
      ...(as ? { user: as.doc, overrideAccess: false } : { overrideAccess: true }),
    });

    return new Set(docs.map(({ id }) => id as DocID));
  };

  const compare = async (stage: string) => {
    const seen = { allowed: 0, refused: 0 };

    const same = (one: boolean, listed: boolean, label: string) => {
      expect(one, `${stage}: ${label}`).toBe(listed);

      seen[listed ? 'allowed' : 'refused'] += 1;
    };

    const request = (as: DriveUser) => booted.frogbot.createRequest({ user: as.doc });

    for (const slug of SLUGS) {
      const { access } = booted.frogbot.collections[slug].config;
      const all = await idsIn(slug, true);
      const saved = await versionsIn(slug);

      for (const person of people) {
        for (const operation of ['read', 'update'] as const) {
          const listed = await idsIn(
            slug,
            await access[operation]({ req: await request(person) } as AccessArgs),
          );

          for (const id of all) {
            const rule = await access[operation]({ req: await request(person), id } as AccessArgs);
            const where: Where = {
              and: [{ id: { equals: id } }, ...(typeof rule === 'object' ? [rule] : [])],
            };

            const allowed = rule !== false && (await idsIn(slug, where)).has(id);

            same(allowed, listed.has(id), `${person.email} ${operation} ${slug} ${id}`);
          }
        }

        const listed = await versionsIn(slug, person);

        for (const id of saved) {
          const version = await booted.frogbot
            .findVersionByID({
              collection: slug,
              id,
              depth: 0,
              trash: true,
              user: person.doc,
              overrideAccess: false,
            })
            .catch(() => null);

          same(Boolean(version), listed.has(id), `${person.email} version ${id} of ${slug}`);
        }
      }
    }

    const files = await booted.frogbot.find({
      collection: 'files',
      depth: 0,
      trash: true,
      pagination: false,
      overrideAccess: true,
    });

    for (const person of people) {
      const { read } = booted.frogbot.collections.files.config.access;
      const listed = await idsIn('files', await read({ req: await request(person) } as AccessArgs));

      for (const { id, url } of files.docs) {
        const { status } = await booted.restClient.get(String(url), { headers: person.headers });

        same(status === 200, listed.has(id), `${person.email} download ${String(url)}`);
      }
    }

    expect(seen.allowed).toBeGreaterThan(0);
    expect(seen.refused).toBeGreaterThan(0);
  };

  it('is the same by id, by version and by download as in a list, through shares, moves and trash', async () => {
    const [ana, sam, lee, kim] = people;

    const post = async (as: DriveUser, url: string, body: Record<string, unknown>) => {
      const { status } = await booted.restClient.post(url, body, { headers: as.headers });

      expect(status).toBe(200);
    };

    const move = (as: DriveUser, folders: Doc[], to: Doc | null) =>
      post(as, '/api/drive/move', {
        items: folders.map(({ id }) => ({ kind: 'folder', id })),
        to: to?.id ?? null,
      });

    const plans = await folder(booted, ana, 'Plans');
    const year = await folder(booted, ana, 'Year', plans.id);
    const quarter = await folder(booted, ana, 'Quarter', year.id);
    const month = await folder(booted, ana, 'Month', quarter.id);
    const team = await folder(booted, sam, 'Team');
    const wiki = await folder(booted, sam, 'Wiki', team.id);
    const own = await folder(booted, lee, 'Own');
    const all = [plans, year, quarter, month, team, wiki, own];

    for (const [index, { id }] of all.entries()) {
      await file(booted, people[index % 4], { name: `in-${index}.txt` });

      const filed = await file(booted, index < 4 ? ana : index < 6 ? sam : lee, {
        name: `filed-${index}.txt`,
        parent: id,
      });

      if (index % 3 === 0) {
        await share(
          booted,
          index < 4 ? ana : lee,
          { kind: 'file', id: filed.id },
          { editors: [kim.id] },
        );
      }
    }

    await share(booted, ana, { kind: 'folder', id: year.id }, { viewers: [lee.id] });
    await share(booted, ana, { kind: 'folder', id: month.id }, { editors: [lee.id] });

    await share(
      booted,
      sam,
      { kind: 'folder', id: team.id },
      { editors: [ana.id], everyone: 'view' },
    );

    await compare('shared');

    await move(ana, [year, quarter], wiki);
    await compare('a parent and its child moved into a folder shared with everyone');

    await move(ana, [quarter], plans);
    await compare('the child moved back');

    await share(booted, sam, { kind: 'folder', id: team.id }, { viewers: [kim.id] });
    await compare('the folder above is no longer shared');

    await post(sam, '/api/drive/purge', { mode: 'trash', folder: team.id });
    await compare('trashed');

    await post(sam, '/api/drive/restore', { items: [{ kind: 'folder', id: wiki.id }] });
    await compare('restored');

    await booted.frogbot.db.updateOne({
      collection: 'folders',
      id: team.id,
      data: { _h_folders: year.id },
      returning: false,
    });

    await compare('a cycle written straight to the database');
  }, 240_000);

  it('answers 404 for an id that no item has or could have', async () => {
    const [ana] = people;

    for (const id of ['abc', '987654']) {
      for (const url of [
        `/api/folders/${id}`,
        `/api/files/${id}`,
        `/api/drive/browse?folder=${id}`,
      ]) {
        const { status } = await booted.restClient.get(url, { headers: ana.headers });

        expect(status, url).toBe(404);
      }
    }
  });

  it('finds nothing for a malformed id asked for on the server', async () => {
    const [ana] = people;
    const { id } = await folder(booted, ana, 'Malformed');

    for (const malformed of ['abc', `${id}abc`]) {
      for (const collection of ['folders', 'files'] as const) {
        const found = await booted.frogbot.findByID({
          collection,
          id: malformed,
          disableErrors: true,
          overrideAccess: false,
          user: ana.doc,
        });

        expect(found, `${collection} ${malformed}`).toBeNull();
      }
    }
  });
});
