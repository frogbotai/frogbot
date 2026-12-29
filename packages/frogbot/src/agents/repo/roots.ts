import {
  entriesOf,
  instructionsIn,
  logSkipped,
  MAX_REPO_FILE_BYTES,
  type RepoFile,
  type RepoTarget,
} from './files.js';

const MAX_FOLDERS = 32;
const BATCH_SIZE = 4;

async function instructionsAtRoot(
  target: RepoTarget,
  folder: string,
): Promise<RepoFile | undefined> {
  try {
    const marker = await target.req.frogbot.vm.files.stat({ ...target, path: `${folder}/.git` });

    if (marker?.type === 'directory' || marker?.type === 'file') {
      return await instructionsIn(target, folder);
    }
  } catch (error) {
    logSkipped(target.req, `instructions in '${folder}'`, error);
  }

  return undefined;
}

/** Instructions for immediate child Git checkouts, including worktrees. Never descend into ordinary folders. */
export async function checkoutInstructions(
  target: RepoTarget,
  signal?: AbortSignal,
): Promise<RepoFile[]> {
  const entries = await entriesOf(target, '.').catch((error: unknown) => {
    logSkipped(target.req, 'checkout list', error);

    return [];
  });

  const folders = entries
    .filter(
      ({ name, type }) =>
        type === 'directory' &&
        name &&
        name !== '.' &&
        name !== '..' &&
        name !== '.git' &&
        !name.includes('/') &&
        !name.includes('\0'),
    )
    .map(({ name }) => name)
    .sort();

  if (folders.length > MAX_FOLDERS) {
    logSkipped(
      target.req,
      'remaining checkouts',
      new Error(`only the first ${MAX_FOLDERS} folders are checked.`),
    );
  }

  const files: RepoFile[] = [];
  let bytes = 0;
  const candidates = folders.slice(0, MAX_FOLDERS);

  for (let index = 0; index < candidates.length; index += BATCH_SIZE) {
    signal?.throwIfAborted();

    const batch = candidates.slice(index, index + BATCH_SIZE);
    const found = await Promise.all(batch.map((folder) => instructionsAtRoot(target, folder)));

    for (const file of found) {
      if (!file) continue;

      const size = Buffer.byteLength(file.text);

      if (bytes + size > MAX_REPO_FILE_BYTES) {
        logSkipped(
          target.req,
          `file '${file.path}'`,
          new Error('checkout instructions would exceed 1 MiB.'),
        );

        continue;
      }

      files.push(file);
      bytes += size;
    }
  }

  return files;
}
