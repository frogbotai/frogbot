import { randomUUID } from 'node:crypto';

import { frogbotError } from 'frogbot';
import type { VMCredentials, VMDriver } from 'frogbot/vm';

import { GIT_CREDENTIAL } from './config.js';
import type { Environment } from './types.js';

/** Where a VM records that its clone and setup script ran. */
export const READY_MARKER = '/.frogbot/environment-ready';

const OUTPUT_LIMIT = 4000;

function quote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

/** Hides credential values in text. `longest` is the longest text it hides. */
export type Mask = ((text: string) => string) & { longest: number };

/** Replaces every credential value, and its base64 form, with `***`. */
export function masker(values: VMCredentials): Mask {
  const secrets = Object.values(values)
    .flatMap((value) => [value, Buffer.from(value).toString('base64')])
    .filter((value) => value.length > 0)
    .sort((a, b) => b.length - a.length);

  return Object.assign(
    (text: string) => secrets.reduce((masked, secret) => masked.replaceAll(secret, '***'), text),
    { longest: secrets[0]?.length ?? 0 },
  );
}

/**
 * Clones the repo into the working directory, unless an earlier attempt did. With a credential for its host, git
 * sends `Authorization: Basic` with the credential's placeholder, which the adapter swaps for the real pair.
 */
export function cloneCommand(
  repo: NonNullable<Environment['repo']>,
  authenticated: boolean,
): string {
  const { origin } = new URL(repo.url);
  const header = authenticated
    ? `-c "http.${origin}/.extraHeader=Authorization: Basic $${GIT_CREDENTIAL}" `
    : '';

  const branch = repo.branch ? `--branch ${quote(repo.branch)} ` : '';

  return `test -e .git || git ${header}clone ${branch}-- ${quote(repo.url)} .`;
}

/**
 * Runs a step to its end and throws `vm.failed` with its masked output when it fails. Output is masked a whole line
 * at a time, before it is cut, so a cut never leaves part of a value. A step of the same kind still
 * running from an earlier attempt is joined instead of started again.
 */
export async function runStep({
  command,
  driver,
  kind,
  mask,
  signal,
}: {
  command: string;
  driver: VMDriver;
  kind: string;
  mask: Mask;
  signal?: AbortSignal;
}): Promise<void> {
  const prefix = `frogbot-environment-${kind}-`;
  const running = (await driver.exec.list()).find(
    ({ execId, running: alive }) => alive && execId.startsWith(prefix),
  );

  const execId = running?.execId ?? `${prefix}${randomUUID()}`;

  if (!running) await driver.exec.start({ execId, command });

  const decoder = new TextDecoder();
  let masked = '';
  let pending = '';
  let after = 0;

  for (;;) {
    signal?.throwIfAborted();

    const read = await driver.exec.read({
      execId,
      after,
      waitMs: 30_000,
      ...(signal ? { signal } : {}),
    });

    for (const chunk of read.chunks) pending += decoder.decode(chunk.data, { stream: true });

    if (pending.length > OUTPUT_LIMIT * 4) pending = mask(pending);

    const end =
      pending.length > OUTPUT_LIMIT * 4
        ? pending.length - Math.max(mask.longest - 1, 0)
        : pending.lastIndexOf('\n') + 1;

    masked = (masked + mask(pending.slice(0, end))).slice(-OUTPUT_LIMIT);
    pending = pending.slice(end);
    after = read.next;

    if (!read.exit) continue;

    if (read.exit.code === 0 && !read.exit.reason) return;

    const tail = (masked + mask(pending)).trim().slice(-OUTPUT_LIMIT);

    throw frogbotError(
      'vm.failed',
      `The environment's ${kind} step exited with ${read.exit.reason ?? `code ${read.exit.code}`}${tail ? `:\n${tail}` : '.'}`,
    );
  }
}

/** Starts the `start` script in the background, for this boot only. */
export async function startScript(driver: VMDriver, command: string): Promise<void> {
  await driver.exec.start({ execId: `frogbot-environment-start-${randomUUID()}`, command });
}

export async function isReady(driver: VMDriver): Promise<boolean> {
  return (await driver.files.stat({ path: READY_MARKER })) !== null;
}

export async function markReady(driver: VMDriver): Promise<void> {
  await driver.files.mkdir({ path: '/.frogbot' });
  await driver.files.write({ path: READY_MARKER, body: new TextEncoder().encode('ready\n') });
}
