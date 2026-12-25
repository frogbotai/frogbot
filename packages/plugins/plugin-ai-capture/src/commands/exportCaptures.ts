import { createWriteStream } from 'node:fs';
import { parseArgs, promisify } from 'node:util';
import { gunzip } from 'node:zlib';

import type { CLICommand, Where } from 'frogbot';

import type { CaptureStorage } from '../types.js';
import { writeCaptureLine } from './exportCapturesStream.js';

const gunzipAsync = promisify(gunzip);

export function parseExportCapturesArgs(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      output: { type: 'string' },
      user: { type: 'string' },
      'api-key': { type: 'string' },
      from: { type: 'string' },
      to: { type: 'string' },
      operation: { type: 'string' },
    },
  });

  for (const name of ['from', 'to'] as const) {
    if (values[name] && Number.isNaN(new Date(values[name]).getTime())) {
      throw new Error(`--${name} must be a valid date`);
    }
  }

  return values;
}

function whereFor({
  user,
  'api-key': apiKey,
  operation,
  from,
  to,
}: ReturnType<typeof parseExportCapturesArgs>): Where | undefined {
  const and: Record<string, unknown>[] = [];
  if (user) and.push({ user: { equals: user } });
  if (apiKey) and.push({ apiKey: { equals: apiKey } });
  if (operation) and.push({ operation: { equals: operation } });
  if (from) and.push({ requestedAt: { greater_than_equal: new Date(from).toISOString() } });
  if (to) and.push({ requestedAt: { less_than_equal: new Date(to).toISOString() } });

  return and.length ? ({ and } as Where) : undefined;
}

export function exportCapturesCommand({
  collectionSlug,
  storage,
}: {
  collectionSlug: string;
  storage: CaptureStorage;
}): CLICommand {
  const run: CLICommand = async ({ args, getFrogBot }) => {
    const parsed = parseExportCapturesArgs(args);
    const frogbot = await getFrogBot({ disableOnInit: true });
    const destination = parsed.output ? createWriteStream(parsed.output) : undefined;
    const output = destination ?? process.stdout;
    let page = 1;

    while (true) {
      const result = await frogbot.find({
        collection: collectionSlug,
        where: whereFor(parsed),
        depth: 0,
        limit: 100,
        page,
        sort: 'requestedAt',
        overrideAccess: true,
      });

      for (const value of result.docs) {
        const blobKey = String((value as Record<string, unknown>).blobKey);
        const json = (await gunzipAsync(await storage.get(blobKey))).toString('utf8');
        await writeCaptureLine(output, json);
      }

      if (!result.hasNextPage) break;
      page = result.nextPage ?? page + 1;
    }

    if (destination) {
      await new Promise<void>((resolve, reject) =>
        destination.end((error?: Error) => (error ? reject(error) : resolve())),
      );
    }
  };

  return Object.assign(run, {
    group: 'AI',
    summary: 'Export captured AI calls as JSONL',
    usage:
      'export:captures [--output <file>] [--user <id>] [--api-key <id>] [--from <date>] [--to <date>] [--operation <name>]',
  });
}
