import { stat } from 'node:fs/promises';
import path from 'node:path';

import type { PayloadRequest, UploadConfig } from 'payload';

import { frogbotError } from '../errors/catalog.js';

type UploadHandler = NonNullable<UploadConfig['handlers']>[number];

const missingFileHandlers = new WeakSet<UploadHandler>();

/** Whether `handler` is the one `missingFileHandler` made, so readers can skip it. */
export function isMissingFileHandler(handler: UploadHandler): boolean {
  return missingFileHandlers.has(handler);
}

function shown(target: string, cwd: string): string {
  const relative = path.relative(cwd, target);

  return relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative : target;
}

/**
 * The last upload handler of a local-storage collection: answers a file that isn't on disk with
 * `upload.file-missing` instead of Payload's bare 500. Steps aside for storage adapters.
 */
export function missingFileHandler(slug: string): UploadHandler {
  const handler: UploadHandler = async (req: PayloadRequest, { params }) => {
    const upload = req.payload.collections[slug]?.config.upload;

    if (!upload || upload.disableLocalStorage) return;
    if (upload.handlers?.at(-1) !== handler) return;

    const cwd = process.cwd();
    const staticDir = path.resolve(upload.staticDir || slug);
    const filePath = path.resolve(staticDir, params.filename);

    if (!filePath.startsWith(`${staticDir}${path.sep}`)) return;

    const missing = await stat(filePath).then(
      () => false,
      (error: unknown) => (error as { code?: string }).code === 'ENOENT',
    );

    if (!missing) return;

    throw frogbotError('upload.file-missing', {
      detail: `File '${params.filename}' for collection '${slug}' isn't on disk at ${shown(filePath, cwd)}.`,
    });
  };

  missingFileHandlers.add(handler);

  return handler;
}
