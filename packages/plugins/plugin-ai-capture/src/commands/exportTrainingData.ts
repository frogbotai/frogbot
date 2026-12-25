import { createWriteStream } from 'node:fs';
import { Writable } from 'node:stream';
import { parseArgs } from 'node:util';

import type { CLICommand, Where } from 'frogbot';

import { exportTrainingData } from '../training/exportTrainingData.js';

type ParsedArgs = {
  where?: Where;
  output?: string;
  pageSize?: number;
};

function parseWhere(value: string): Where {
  try {
    return JSON.parse(value) as Where;
  } catch {
    throw new Error('--where must be valid JSON');
  }
}

function parsePageSize(value: string): number {
  const pageSize = Number(value);

  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw new Error('--page-size must be a positive integer');
  }

  return pageSize;
}

export function parseExportTrainingDataArgs(args: string[]): ParsedArgs {
  const {
    values: { output, where, 'page-size': pageSize },
  } = parseArgs({
    args,
    options: {
      output: { type: 'string' },
      where: { type: 'string' },
      'page-size': { type: 'string' },
    },
  });

  return {
    output,
    where: where === undefined ? undefined : parseWhere(where),
    pageSize: pageSize === undefined ? undefined : parsePageSize(pageSize),
  };
}

const exportTrainingDataRun: CLICommand = async ({ args, getFrogBot }) => {
  const { where, output, pageSize } = parseExportTrainingDataArgs(args);
  const frogbot = await getFrogBot({ disableOnInit: true });

  const stream = exportTrainingData(frogbot, { where, pageSize, overrideAccess: true });
  const destination = output ? createWriteStream(output) : process.stdout;

  await stream.pipeTo(Writable.toWeb(destination) as WritableStream<Uint8Array>);

  if (output) process.stdout.write(`[frogbot] training data written to ${output}\n`);
};

/** `frogbot export:training-data`: writes chats as JSONL training data, to stdout or `--output`. */
export const exportTrainingDataCommand: CLICommand = Object.assign(exportTrainingDataRun, {
  group: 'AI',
  summary: 'Export chats as JSONL training data',
  usage: 'export:training-data [--output <file>] [--where <json>] [--page-size <n>]',
});
