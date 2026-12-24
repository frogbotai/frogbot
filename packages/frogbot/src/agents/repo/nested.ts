import { posix } from 'node:path';

import type { ModelMessage } from 'ai';

import type { FrogBotRequest } from '../../types/request.js';
import { connectedDriver } from '../../vm/operations.js';
import { REPO_TEXT_RULE } from './block.js';
import { instructionsIn, type RepoFile } from './files.js';

const DELIVERED = /<repository-context-[0-9a-f]{12} path="([^"\n]*)" sha256="([0-9a-f]{64})">/g;

/** The key a delivered file is known by: its path and SHA-256. */
export function deliveryKey({ path, sha256 }: Pick<RepoFile, 'path' | 'sha256'>): string {
  return `${path}\0${sha256}`;
}

function stringsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(stringsIn);
  if (value && typeof value === 'object') return Object.values(value).flatMap(stringsIn);

  return [];
}

/** The nested instruction files the model was already sent in `messages`, as `path` and `sha256` keys. */
export function deliveredIn(messages: readonly ModelMessage[]): Set<string> {
  return new Set(
    messages
      .filter(({ role }) => role === 'tool')
      .flatMap(({ content }) => stringsIn(content))
      .flatMap((text) =>
        [...text.matchAll(DELIVERED)].map(([, path = '', sha256 = '']) =>
          deliveryKey({ path, sha256 }),
        ),
      ),
  );
}

/**
 * One nested instruction file, fenced, with its path and SHA-256 in the opening tag. The tag comes from the file's own
 * hash, which its text can't hold, so the same file reads the same on every turn and the cached prefix holds.
 */
export function formatNested(file: Pick<RepoFile, 'path' | 'sha256' | 'text'>): string {
  const tag = `repository-context-${file.sha256.slice(0, 12)}`;

  return [
    `<${tag} path="${file.path}" sha256="${file.sha256}">`,
    REPO_TEXT_RULE,
    `These are the instructions for the folder ${posix.dirname(file.path)}.`,
    '',
    file.text.trimEnd(),
    `</${tag}>`,
  ].join('\n');
}

/**
 * The `AGENTS.md`, else `CLAUDE.md`, of each folder from the read path's folder (the folder itself when `directory`)
 * up to, not including, the VM's working directory, nearest last, with paths relative to it. A path outside the working
 * directory has none. A file whose `path` and `sha256` are in `delivered`, or that is the path read, is left out.
 */
export async function nestedInstructions({
  req,
  vmId,
  path,
  overrideAccess,
  directory = false,
  delivered = new Set(),
}: {
  req: FrogBotRequest;
  vmId: string;
  path: string;
  overrideAccess: boolean;
  directory?: boolean;
  delivered?: ReadonlySet<string>;
}): Promise<RepoFile[]> {
  const target = { req, overrideAccess, id: vmId };
  const { cwd } = await connectedDriver({ frogbot: req.frogbot, call: target, kind: 'read' });
  const read = posix.relative(cwd, posix.resolve(cwd, path));

  if (read === '' || read === '..' || read.startsWith('../') || posix.isAbsolute(read)) return [];

  const start = directory ? read : posix.dirname(read);
  const folders: string[] = [];

  for (let folder = start; folder !== '.' && folder !== ''; folder = posix.dirname(folder)) {
    folders.unshift(folder);
  }

  const files = await Promise.all(folders.map((folder) => instructionsIn(target, folder)));

  return files.flatMap((file) =>
    file && file.path !== read && !delivered.has(deliveryKey(file)) ? [file] : [],
  );
}
