import { createHash } from 'node:crypto';

import { z } from 'zod';

import { defineAction } from './define.js';
import { readInput, readRows, requestOptions, rowNumber, rowOutput } from './shared.js';

const nextInput = readInput.extend({
  startRow: rowNumber.default(1),
  batchSize: rowNumber.default(1),
  memoryKey: z.string().min(1).default('row_number'),
});

export const getNextRows = defineAction({
  slug: 'getNextRows',
  label: { en: 'Get next rows' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'got the next rows from Google Sheets'
      : `got the next rows from Google Sheets ${calls.length} times`,
  description:
    'Read and persist the next batch under an owner-, instance-, and worksheet-scoped memory key.',
  input: nextInput,
  output: z.array(rowOutput),
  idempotent: false,
  async run(args) {
    const { req, input } = args;
    requestOptions(req);
    const owner = req.user ? [req.user.collection, req.user.id] : ['developer'];
    if (req.user && (!req.user.collection || req.user.id == null)) {
      throw new Error('A persistent Sheets cursor requires an identifiable owner.');
    }

    let instanceSlug: string | undefined;

    for (const instance of req.frogbot.config.pieces.instances) {
      if (instance.piece !== 'google-sheets') continue;
      const client = await instance.client({ req }).catch(() => undefined);
      if (client === args.client) {
        instanceSlug = instance.slug;
        break;
      }
    }

    if (!instanceSlug) {
      throw new Error(
        "Use this Google Sheets instance in an agent's tools or triggers, or in `connections`, before using a persistent cursor.",
      );
    }

    const key = `pieces:google-sheets:cursor:${createHash('sha256')
      .update(
        JSON.stringify([owner, instanceSlug, input.spreadsheetId, input.sheetId, input.memoryKey]),
      )
      .digest('hex')}`;

    return req.frogbot.kv.lock(`${key}:lock`, 30_000, async ({ signal: lease }) => {
      const signal = req.signal ? AbortSignal.any([req.signal, lease]) : lease;
      signal.throwIfAborted();
      const stored = await req.frogbot.kv.get(key);
      const start =
        stored == null ? input.startRow : z.number().int().positive().max(10_000_001).parse(stored);

      const lockedArgs = {
        ...args,
        req: new Proxy(req, {
          get: (target, property) =>
            property === 'signal' ? signal : Reflect.get(target, property),
        }),
      };

      let rows = await readRows(lockedArgs, start, start + input.batchSize - 1);
      if (rows.length < input.batchSize) {
        rows = (await readRows(lockedArgs, start)).slice(0, input.batchSize);
      }

      signal.throwIfAborted();
      if (rows.length) await req.frogbot.kv.set(key, start + rows.length);
      signal.throwIfAborted();

      return rows;
    });
  },
});
