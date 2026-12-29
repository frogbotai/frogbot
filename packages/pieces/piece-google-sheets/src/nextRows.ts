import { createHash } from 'node:crypto';

import { times } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from './define.js';
import { readRows } from './readRows.js';
import { readInput, rowNumber, rowOutput } from './schemas.js';

const nextInput = readInput.extend({
  startRow: rowNumber.default(1),
  batchSize: rowNumber.default(1),
  memoryKey: z.string().min(1).default('row_number'),
});

export const getNextRows = defineAction({
  slug: 'getNextRows',
  label: { en: 'Get next rows' },
  summary: times('got the next rows from Google Sheets'),
  description:
    'Read and persist the next batch under an owner-, instance-, and worksheet-scoped memory key.',
  input: nextInput,
  output: z.array(rowOutput),
  idempotent: false,
  async run(args) {
    const { req, input, instanceSlug } = args;
    const owner = req.user ? [req.user.collection, req.user.id] : ['developer'];
    if (req.user && (!req.user.collection || req.user.id == null)) {
      throw new Error('A persistent Sheets cursor requires an identifiable owner.');
    }

    const key = `pieces:google-sheets:cursor:${createHash('sha256')
      .update(
        JSON.stringify([owner, instanceSlug, input.spreadsheetId, input.sheetId, input.memoryKey]),
      )
      .digest('hex')}`;

    return req.frogbot.kv.lock(`${key}:lock`, 30_000, async ({ signal: lease }) => {
      const signal = AbortSignal.any([args.signal, lease].filter((entry) => entry != null));
      signal.throwIfAborted();
      const stored = await req.frogbot.kv.get(key);
      const start =
        stored == null ? input.startRow : z.number().int().positive().max(10_000_001).parse(stored);

      const lockedArgs = { ...args, signal };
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
