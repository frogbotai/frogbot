import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import type { Where } from 'payload';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildConfig } from '../../../packages/frogbot/src/config/build.js';
import { FrogBot } from '../../../packages/frogbot/src/frogbot.js';

const PEOPLE = 4;
const EDITS = 14;
const seeds = [1, 2];

type Row = {
  id: number;
  _order: string;
  name: string;
  owner: string;
  size: number;
  state: string;
  tags: { tag: string }[];
};

type Edit = (frogbot: FrogBot, owner: string) => Promise<unknown>;

function seededRandom(seed: number) {
  let state = seed;

  return (below: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;

    return Math.floor((state / 2 ** 32) * below);
  };
}

function planEdits(random: (below: number) => number): Edit[] {
  let created = 0;

  const tags = () => Array.from({ length: random(4) }, () => ({ tag: `t${random(50)}` }));
  const own = (owner: string, below: number): Where => ({
    and: [{ owner: { equals: owner } }, { size: { less_than: below } }],
  });

  const add = (count: number): Edit => {
    const rows = Array.from({ length: count }, () => ({
      name: random(12) === 0 ? 'refused' : `row ${created++}`,
      size: random(100),
      state: 'open',
      tags: tags(),
    }));

    return async (frogbot, owner) => {
      const outcomes: string[] = [];

      for (const row of rows) {
        await frogbot
          .create({ collection: 'rows', data: { ...row, owner }, overrideAccess: true })
          .then(
            () => outcomes.push('saved'),
            (error: Error) => outcomes.push(error.message),
          );
      }

      return outcomes;
    };
  };

  const edit = (): Edit => {
    const below = random(110);
    const data = { state: `state ${random(1000)}`, ...(random(2) && { tags: tags() }) };

    return async (frogbot, owner) => {
      const { docs, errors } = await frogbot.update({
        collection: 'rows',
        data,
        overrideAccess: true,
        sort: 'name',
        where: own(owner, below),
      });

      return { docs: (docs as unknown as Row[]).map(({ name }) => name), errors: errors.length };
    };
  };

  const remove = (): Edit => {
    const from = 60 + random(40);

    return async (frogbot, owner) => {
      const { docs } = await frogbot.delete({
        collection: 'rows',
        overrideAccess: true,
        where: { and: [{ owner: { equals: owner } }, { size: { greater_than: from } }] },
      });

      return docs.length;
    };
  };

  const read = (): Edit => {
    const below = random(110);

    return async (frogbot, owner) => {
      const { docs } = await frogbot.find({
        collection: 'rows',
        overrideAccess: true,
        pagination: false,
        sort: 'name',
        where: own(owner, below),
      });

      return (docs as unknown as Row[]).map(({ name, state, tags }) => [name, state, tags.length]);
    };
  };

  const kinds = [() => add(1 + random(4)), edit, edit, remove, read];

  return [add(35), ...Array.from({ length: EDITS }, () => kinds[random(kinds.length)]())];
}

async function boot(transactions: boolean) {
  const dir = await mkdtemp(join(tmpdir(), 'frogbot-concurrent-work-'));

  const config = await buildConfig({
    secret: 'test-secret',
    db: sqliteAdapter({
      client: { url: `file:${join(dir, 'test.db')}` },
      transactionOptions: transactions ? {} : false,
    }),
    collections: [
      {
        slug: 'rows',
        orderable: true,
        versions: { maxPerDoc: 0 },
        hooks: {
          afterChange: [
            async ({ doc, operation, req }) => {
              await req.frogbot.create({
                collection: 'log',
                data: { name: doc.name, owner: doc.owner, text: `${operation} ${doc.state}` },
                overrideAccess: true,
                req,
              });

              if (doc.name === 'refused') throw new Error('Refused');
            },
          ],
        },
        fields: [
          { name: 'name', type: 'text' },
          { name: 'owner', type: 'text', index: true },
          { name: 'state', type: 'text' },
          { name: 'size', type: 'number' },
          { name: 'tags', type: 'array', fields: [{ name: 'tag', type: 'text' }] },
        ],
      },
      {
        slug: 'log',
        fields: [
          { name: 'name', type: 'text' },
          { name: 'owner', type: 'text' },
          { name: 'text', type: 'text' },
        ],
      },
    ],
  });

  const frogbot = await new FrogBot().init({ config });

  let runs = 0;

  const work = async ({ seed, together }: { seed: number; together: boolean }) => {
    const run = runs++;

    const people = Array.from({ length: PEOPLE }, (_, person) => ({
      owner: `run ${run} person ${person}`,
      edits: planEdits(seededRandom(seed * 100 + person)),
    }));

    const doAll = async ({ edits, owner }: (typeof people)[number]) => {
      const results: unknown[] = [];

      for (const edit of edits) results.push(await edit(frogbot, owner));

      return results;
    };

    const results: unknown[][] = [];

    if (together) results.push(...(await Promise.all(people.map(doAll))));
    else for (const person of people) results.push(await doAll(person));

    const left = await Promise.all(
      people.map(async ({ owner }) => {
        const args = {
          overrideAccess: true,
          pagination: false,
          where: { owner: { equals: owner } },
        } as const;

        const { docs: rows } = await frogbot.find({ collection: 'rows', ...args });
        const { docs: log } = await frogbot.find({ collection: 'log', ...args });

        return {
          rows: (rows as unknown as Row[])
            .map(({ name, size, state, tags }) =>
              JSON.stringify([name, size, state, tags.map(({ tag }) => tag)]),
            )
            .sort(),
          log: log.map(({ name, text }) => `${name} ${text}`).sort(),
        };
      }),
    );

    return { results, left };
  };

  const places = async () => {
    const { docs } = await frogbot.find({
      collection: 'rows',
      overrideAccess: true,
      pagination: false,
    });

    return (docs as unknown as Row[]).map(({ _order }) => _order);
  };

  const stop = async () => {
    await frogbot.destroy();
    await rm(dir, { recursive: true, force: true });
  };

  return { places, stop, work };
}

/** Compares what several people leave behind when they work at once with what they leave one after another. */
export function describeConcurrentWork({ transactions }: { transactions: boolean }) {
  describe(`random work by several people at once, transactions ${transactions ? 'on' : 'off'}`, () => {
    let server: Awaited<ReturnType<typeof boot>>;

    beforeAll(async () => {
      server = await boot(transactions);
    }, 120_000);

    afterAll(async () => {
      await server.stop();
    });

    it.each(seeds)(
      'gives everyone what they get working one after another, run %i',
      async (seed) => {
        const together = await server.work({ seed, together: true });

        expect(together).toEqual(await server.work({ seed, together: false }));

        if (!transactions) return;

        const places = await server.places();

        expect(new Set(places).size).toBe(places.length);
      },
      120_000,
    );
  });
}
