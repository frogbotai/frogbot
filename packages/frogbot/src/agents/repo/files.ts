import { createHash } from 'node:crypto';
import { posix } from 'node:path';

import { isFrogBotError } from '../../errors/FrogBotError.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { VMDirEntry } from '../../vm/types.js';

/** One VM, read as the run's user. */
export type RepoTarget = { req: FrogBotRequest; overrideAccess: boolean; id: string };

/** A repo file whose text an agent is shown. */
export type RepoFile = { path: string; text: string; sha256: string };

/** The instruction files a folder can hold, the first one found winning. */
export const INSTRUCTION_FILES = ['AGENTS.md', 'CLAUDE.md'] as const;

const ABSENT = ['vm.not-found', 'vm.is-a-directory', 'vm.not-a-directory'] as const;

function absent(error: unknown): boolean {
  return ABSENT.some((code) => isFrogBotError(error, code));
}

/** The file's text, or `undefined` when nothing readable is at `path`. */
export async function readText(target: RepoTarget, path: string): Promise<string | undefined> {
  try {
    const { body } = await target.req.frogbot.vm.files.read({ ...target, path });

    return await new Response(body).text();
  } catch (error) {
    if (absent(error)) return undefined;

    throw error;
  }
}

/** The folder's entries, or none when nothing is at `path`. */
export async function entriesOf(target: RepoTarget, path: string): Promise<VMDirEntry[]> {
  try {
    return await target.req.frogbot.vm.files.list({ ...target, path });
  } catch (error) {
    if (absent(error)) return [];

    throw error;
  }
}

/** The SHA-256 hex of `text`. */
export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** `AGENTS.md` in `folder`, else `CLAUDE.md`, or `undefined` when it has neither. */
export async function instructionsIn(
  target: RepoTarget,
  folder: string,
): Promise<RepoFile | undefined> {
  for (const name of INSTRUCTION_FILES) {
    const path = folder ? posix.join(folder, name) : name;
    const text = await readText(target, path);

    if (text !== undefined && text.trim() !== '') return { path, text, sha256: sha256(text) };
  }

  return undefined;
}

/** Logs why repo text was left out. Reading it never fails the turn or the tool call. */
export function logSkipped(req: FrogBotRequest, what: string, error: unknown): void {
  req.frogbot.logger.warn(
    `[frogbot] Left the repo's ${what} out: ${error instanceof Error ? error.message : String(error)}`,
  );
}
