import { availableParallelism } from 'os';
import { Worker } from 'worker_threads';

import type { AttachmentFile } from '../attachmentParts.js';
import type { OfficeResult } from './officeRead.js';
import { MAX_EXPANSION_BYTES, OfficeFileError } from './zipGuard.js';

export type OfficeKind = 'docx' | 'pptx' | 'xlsx';

export type OfficeTextProps = {
  bytes: Uint8Array;
  filename: string;
  kind: OfficeKind;
};

/** A worker that hasn't answered by then is stopped, and the file is refused as too large. */
export const OFFICE_TIMEOUT_MS = 20_000;

const OFFICE_TYPES = new Map<string, OfficeKind>([
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx'],
  ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'pptx'],
]);

const OTHER_OFFICE_EXTENSIONS = new Set([
  'doc',
  'docm',
  'dot',
  'dotm',
  'dotx',
  'odp',
  'ods',
  'odt',
  'ppt',
  'pptm',
  'xls',
  'xlsb',
  'xlsm',
  'xlt',
  'xltm',
  'xltx',
]);

function fileExtension(filename = ''): string {
  const index = filename.lastIndexOf('.');

  return index === -1 ? '' : filename.slice(index + 1).toLowerCase();
}

export function officeKind({ mediaType, filename }: AttachmentFile): OfficeKind | undefined {
  const extension = fileExtension(filename);

  if (extension === 'docx' || extension === 'pptx' || extension === 'xlsx') return extension;

  if (OTHER_OFFICE_EXTENSIONS.has(extension)) return undefined;

  const type = mediaType?.split(';', 1)[0]?.trim().toLowerCase() ?? '';

  return OFFICE_TYPES.get(type);
}

const HEAP_PER_EXPANDED_BYTE = 64;

const MAX_HEAP_MB = (MAX_EXPANSION_BYTES / 1024 ** 2) * HEAP_PER_EXPANDED_BYTE;

const MAX_WORKERS = availableParallelism();

const waiting: (() => void)[] = [];

let running = 0;

async function takeSlot(): Promise<void> {
  if (running === MAX_WORKERS) return new Promise((resolve) => waiting.push(resolve));

  running += 1;
}

function freeSlot() {
  const next = waiting.shift();

  if (next) next();
  else running -= 1;
}

async function runWorker({ bytes, filename, kind }: OfficeTextProps): Promise<OfficeResult> {
  const copy = new Uint8Array(bytes);

  const worker = new Worker(new URL('./officeWorker.js', import.meta.url), {
    workerData: { bytes: copy, filename, kind } satisfies OfficeTextProps,
    transferList: [copy.buffer],
    resourceLimits: { maxOldGenerationSizeMb: MAX_HEAP_MB },
  });

  let timer: NodeJS.Timeout | undefined;

  try {
    return await new Promise<OfficeResult>((resolve, reject) => {
      timer = setTimeout(() => resolve({ error: 'too-large' }), OFFICE_TIMEOUT_MS);

      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', (code) => reject(new Error(`The worker exited with code ${code}`)));
    });
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}

function workerFailure(cause: unknown): OfficeResult {
  if ((cause as NodeJS.ErrnoException).code === 'ERR_WORKER_OUT_OF_MEMORY') {
    return { error: 'too-large', cause };
  }

  // eslint-disable-next-line no-console -- officeText has no request, so no app logger
  console.error('[frogbot] The worker that reads Office files failed', cause);

  return { error: 'invalid', cause };
}

/**
 * Reads an Office file's text in a worker, so inflating and parsing never block the server. Refuses
 * the file as `too-large` if the worker takes longer than 20 seconds or runs out of memory. Reads
 * one file per CPU core at a time and the rest in turn. The 20 seconds start with a file's own turn,
 * so a wait always ends and a busy server never refuses a file.
 */
export async function officeText(props: OfficeTextProps): Promise<string> {
  await takeSlot();

  const result = await runWorker(props).catch(workerFailure).finally(freeSlot);

  if ('error' in result) throw new OfficeFileError(result.error, { cause: result.cause });

  return result.text;
}
