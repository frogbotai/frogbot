import { randomUUID } from 'node:crypto';
import { inspect } from 'node:util';

import { frogbotError, type FrogBotErrorCode, isFrogBotError } from 'frogbot';
import type { VMCredentials, VMDriver } from 'frogbot/vm';

import { GIT_CREDENTIAL } from './config.js';
import type { Environment, Repository } from './types.js';

const OUTPUT_LIMIT = 4000;

const DEFAULT_AUTHOR = { name: 'FrogBot', email: 'noreply@frogbot.ai' };

const prefixOf = (kind: string) => `frogbot-environment-${kind}-`;

function quote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

/** Hides credential values in text. `longest` is the longest text it hides. */
export type Mask = ((text: string) => string) & { longest: number };

/** Replaces every credential value, its base64 form and each line of a multi-line value with `***`. */
export function masker(values: VMCredentials): Mask {
  const secrets = Object.values(values)
    .flatMap((value) => [
      value,
      Buffer.from(value).toString('base64'),
      ...(value.includes('\n') ? value.split('\n').map((line) => line.trim()) : []),
    ])
    .filter((value) => value.length > 0)
    .sort((a, b) => b.length - a.length);

  return Object.assign(
    (text: string) => secrets.reduce((masked, secret) => masked.replaceAll(secret, '***'), text),
    { longest: secrets[0]?.length ?? 0 },
  );
}

/**
 * Makes every git command in the VM authenticate to the repo's origin. It writes the credential's placeholder, which
 * the adapter swaps for the real `Authorization: Basic` pair, and runs on each boot because a boot may change it.
 */
export function gitAuthCommand(repo: Repository, credential = GIT_CREDENTIAL): string {
  const scope = repo.directory ? repo.url : `${new URL(repo.url).origin}/`;
  const key = `http.${scope}.extraHeader`;

  return `git config --global --replace-all ${quote(key)} "Authorization: Basic $${credential}"`;
}

/** Names who commits are by, on each boot, so a changed `repo.author` reaches a VM that is already set up. */
export function gitAuthorCommand({
  author = DEFAULT_AUTHOR,
}: NonNullable<Environment['repo']>): string {
  return `git config --global user.name ${quote(author.name)} && git config --global user.email ${quote(author.email)}`;
}

/** Preserve local changes on retry. Never adopt an unrelated checkout or follow a directory symlink. */
export function cloneCommand(repo: Repository): string {
  const branch = repo.branch ? `--branch ${quote(repo.branch)} ` : '';
  const target = repo.directory ? quote(repo.directory) : '.';
  const url = quote(repo.url);

  return [
    `if test -L ${target} || test -L ${target}/.git; then`,
    `  echo 'Refusing to follow a symlink during checkout in' ${target} >&2; exit 1`,
    `elif test -e ${target}/.git; then`,
    `  test -d ${target}/.git && test "$(git -C ${target} config --local --get-all remote.origin.url)" = ${url} ||`,
    `    { echo 'Repository origin does not match the requested checkout in' ${target} >&2; exit 1; }`,
    `else`,
    `  git clone ${branch}-- ${url} ${target}`,
    `fi`,
  ].join('\n');
}

/**
 * Runs a step to its end and throws `vm.start-failed` with its masked output when it fails. Output is masked a whole line
 * at a time, before it is cut, so a cut never leaves part of a value. A step of the same kind still
 * running from an earlier attempt is joined instead of started again.
 */
export async function runStep({
  command,
  driver,
  join,
  kind,
  mask,
  signal,
}: {
  command: string;
  driver: VMDriver;
  join?: string;
  kind: string;
  mask: Mask;
  signal?: AbortSignal;
}): Promise<void> {
  const prefix = prefixOf(kind);
  const running =
    join ??
    (await driver.exec.list()).find(
      ({ execId, running: alive }) => alive && execId.startsWith(prefix),
    )?.execId;

  const execId = running ?? `${prefix}${randomUUID()}`;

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
      'vm.start-failed',
      `The environment's ${kind} step exited with ${read.exit.reason ?? `code ${read.exit.code}`}${tail ? `:\n${tail}` : '.'}`,
    );
  }
}

/** Starts the `start` script in the background, for this boot only. */
export async function startScript(driver: VMDriver, command: string): Promise<void> {
  await driver.exec.start({ execId: `frogbot-environment-start-${randomUUID()}`, command });
}

/** Find the step to join after another server began cloning or running setup. */
export async function runningStep(driver: VMDriver) {
  const executions = await driver.exec.list();

  for (const kind of ['setup', 'clone'] as const) {
    const execution = executions.find(
      ({ execId, running }) => running && execId.startsWith(prefixOf(kind)),
    );

    if (execution) return { kind, execId: execution.execId };
  }
}

/** Runs `run`, and rethrows its error with every value in it hidden. One with a value anywhere loses its cause. */
export async function masked<T>(mask: Mask, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const hidden = mask(message);
    const printed = inspect(error, {
      depth: 10,
      maxArrayLength: Infinity,
      maxStringLength: Infinity,
    });

    if (mask(printed) === printed && error instanceof Error) throw error;

    if (isFrogBotError(error) && Object.hasOwn(frogbotError.definitions, error.code)) {
      throw frogbotError(error.code as FrogBotErrorCode, { detail: hidden, status: error.status });
    }

    throw Object.assign(new Error(hidden), error instanceof Error && { name: mask(error.name) });
  }
}
