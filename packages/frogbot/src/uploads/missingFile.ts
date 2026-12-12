import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';

import type { PayloadRequest, UploadConfig } from 'payload';

import { frogbotError } from '../errors/catalog.js';

type UploadHandler = NonNullable<UploadConfig['handlers']>[number];

type UploadCollection = { slug: string; upload?: boolean | UploadConfig };

type WarnLogger = { warn: (message: string) => void };

const missingFileHandlers = new WeakSet<UploadHandler>();

/** Whether `handler` is the one `missingFileHandler` made, so readers can skip it. */
export function isMissingFileHandler(handler: UploadHandler): boolean {
  return missingFileHandlers.has(handler);
}

function shown(target: string, cwd: string): string {
  const relative = path.relative(cwd, target);

  return relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative : target;
}

function moveHint(slug: string): string {
  if (slug === 'files') {
    return "Move the files in files/ into files/files, or set upload.staticDir: 'files'.";
  }

  return `Move them (mv ${slug} files/${slug}) or set upload.staticDir: '${slug}'.`;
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
      ...(upload.staticDir === `files/${slug}` ? { hint: moveHint(slug) } : {}),
    });
  };

  missingFileHandlers.add(handler);

  return handler;
}

async function hasEntries(folder: string, ignore: Set<string> = new Set()): Promise<boolean> {
  return readdir(folder).then(
    (entries) => entries.some((entry) => !entry.startsWith('.') && !ignore.has(entry)),
    () => false,
  );
}

/**
 * Warns once per local-storage upload collection whose files still sit in `<slug>/`, the
 * default folder before 0.44, while the default `files/<slug>/` is missing or empty.
 */
export async function warnMovedStaticDirs({
  collections,
  logger,
  cwd = process.cwd(),
}: {
  collections: UploadCollection[];
  logger: WarnLogger;
  cwd?: string;
}): Promise<void> {
  const local = collections.filter(
    (entry): entry is { slug: string; upload: UploadConfig } =>
      typeof entry.upload === 'object' && !entry.upload.disableLocalStorage,
  );

  const filesRoot = path.resolve(cwd, 'files');
  const underFiles = new Set(
    local.map(
      ({ upload }) =>
        path.relative(filesRoot, path.resolve(cwd, upload.staticDir ?? '')).split(path.sep)[0],
    ),
  );

  for (const { slug, upload } of local) {
    const folder = `files/${slug}`;

    if (upload.staticDir !== folder) continue;

    const ignore = slug === 'files' ? underFiles : new Set<string>();

    if (!(await hasEntries(path.resolve(cwd, slug), ignore))) continue;
    if (await hasEntries(path.resolve(cwd, folder))) continue;

    logger.warn(
      `[frogbot] Upload collection '${slug}' now stores files in ${folder} (was ${slug}/). ${moveHint(slug)}`,
    );
  }
}
