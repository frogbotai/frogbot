import { Worker } from 'worker_threads';

import type { AttachmentFile } from '../attachmentParts.js';
import type { OfficeResult } from './officeRead.js';
import { OfficeFileError } from './zipGuard.js';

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

const MAX_WORKERS = 4;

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

async function runWorker(props: OfficeTextProps): Promise<OfficeResult> {
  const bytes = new Uint8Array(props.bytes);

  const worker = new Worker(new URL('./officeWorker.js', import.meta.url), {
    workerData: { ...props, bytes } satisfies OfficeTextProps,
    transferList: [bytes.buffer],
  });

  let timer: NodeJS.Timeout | undefined;

  try {
    return await new Promise<OfficeResult>((resolve) => {
      timer = setTimeout(() => resolve({ error: 'too-large' }), OFFICE_TIMEOUT_MS);

      worker.once('message', resolve);
      worker.once('error', (cause) => resolve({ error: 'invalid', cause }));
      worker.once('exit', () => resolve({ error: 'invalid' }));
    });
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}

/**
 * Reads an Office file's text in a worker, so inflating and parsing never block the server. Refuses
 * the file as `too-large` if the worker takes longer than 20 seconds. Reads four files at a time;
 * the rest wait for their turn, so many uploads at once don't use up the server's memory.
 */
export async function officeText(props: OfficeTextProps): Promise<string> {
  await takeSlot();

  const result = await runWorker(props).finally(freeSlot);

  if ('error' in result) throw new OfficeFileError(result.error, { cause: result.cause });

  return result.text;
}
