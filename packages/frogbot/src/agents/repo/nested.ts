import { posix } from 'node:path';

import { getToolName, isToolUIPart, type UIMessage } from 'ai';

import type { FrogBotRequest } from '../../types/request.js';
import { isRecord } from '../../utilities/isRecord.js';
import { connectedDriver } from '../../vm/operations.js';
import { quotedPath, REPO_TEXT_RULE } from './fence.js';
import { instructionsIn, type RepoFile } from './files.js';

/** The key a delivered file is known by: its path and SHA-256. */
export function deliveryKey({ path, sha256 }: Pick<RepoFile, 'path' | 'sha256'>): string {
  return `${path}\0${sha256}`;
}

function instructionsOf(output: unknown): Pick<RepoFile, 'path' | 'sha256'>[] {
  if (!isRecord(output) || !Array.isArray(output.instructions)) return [];

  return output.instructions.flatMap((file: unknown) =>
    isRecord(file) && typeof file.path === 'string' && typeof file.sha256 === 'string'
      ? [{ path: file.path, sha256: file.sha256 }]
      : [],
  );
}

/**
 * The nested instruction files `read` already sent in `messages`, the chat's stored history since its latest
 * compaction, as `path` and `sha256` keys. Only a stored `read` result counts, never text that looks like one.
 */
export function deliveredIn(messages: readonly UIMessage[]): Set<string> {
  return new Set(
    messages.flatMap(({ parts }) =>
      parts.flatMap((part) =>
        isToolUIPart(part) && part.state === 'output-available' && getToolName(part) === 'read'
          ? instructionsOf(part.output).map(deliveryKey)
          : [],
      ),
    ),
  );
}

/**
 * One nested instruction file, fenced, with its path, as a JSON string, and SHA-256 in the opening tag. The tag comes
 * from the file's own hash, which its text can't hold, so the same file reads the same on every turn and the cached
 * prefix holds. The path is escaped, so a folder name can't close the fence.
 */
export function formatNested(file: Pick<RepoFile, 'path' | 'sha256' | 'text'>): string {
  const tag = `repository-context-${file.sha256.slice(0, 12)}`;

  return [
    `<${tag} path=${quotedPath(file.path)} sha256="${file.sha256}">`,
    REPO_TEXT_RULE,
    `These are the instructions for the folder ${quotedPath(posix.dirname(file.path))}.`,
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
