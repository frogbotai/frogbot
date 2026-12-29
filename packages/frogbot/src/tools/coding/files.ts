import { posix } from 'node:path';

import { frogbotError } from '../../errors/catalog.js';
import { isFrogBotError } from '../../errors/isFrogBotError.js';
import type { VMTargetArgs } from '../../vm/types.js';
import type { ToolCtx } from '../types.js';

/** Throws a tool error whose `detail` the model reads. */
export function refuse(detail: string, hint?: string): never {
  throw frogbotError('request.rejected', { detail, ...(hint ? { hint } : {}) });
}

function stepsTo(path: string): string[] {
  const normal = posix.normalize(path);
  const absolute = normal.startsWith('/');
  const parts = normal.split('/').filter((part) => part && part !== '.');

  return parts
    .map((_, index) => `${absolute ? '/' : ''}${parts.slice(0, index + 1).join('/')}`)
    .filter((step) => posix.basename(step) !== '..');
}

/** Refuses a path that is, or goes through, a symlink, so a write never lands outside where it names. */
export async function refuseLinks(ctx: ToolCtx, target: VMTargetArgs, path: string): Promise<void> {
  const stats = await Promise.all(
    stepsTo(path).map(async (step) => ({
      step,
      stat: await ctx.req.frogbot.vm.files.stat({ ...target, path: step }),
    })),
  );

  const link = stats.find(({ stat }) => stat?.type === 'symlink');

  if (link) {
    refuse(
      link.step === posix.normalize(path)
        ? `'${path}' is a symlink. Write to the file it points to instead.`
        : `'${path}' goes through the symlink '${link.step}'. Use the path it points to instead.`,
    );
  }
}

/** The whole file as bytes. */
export async function readBytes(
  ctx: ToolCtx,
  target: VMTargetArgs,
  path: string,
  range?: { offset: number; length: number },
): Promise<Uint8Array> {
  const { body } = await ctx.req.frogbot.vm.files.read({
    ...target,
    path,
    ...(range ? { range } : {}),
    ...(ctx.abortSignal ? { signal: ctx.abortSignal } : {}),
  });

  return new Uint8Array(await new Response(body).arrayBuffer());
}

/** Turns the VM's own file errors into ones that tell the model what to do next. */
export async function plainFileErrors<T>(path: string, call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (isFrogBotError(error, 'vm.not-found')) {
      refuse(`Nothing is at '${path}'.`, 'Check the path with `glob` or `read` on its directory.');
    }

    if (isFrogBotError(error, 'vm.is-a-directory')) refuse(`'${path}' is a directory.`);

    if (isFrogBotError(error, 'vm.not-a-directory')) {
      refuse(`A part of '${path}' is a file, not a directory.`);
    }

    throw error;
  }
}

const queues = new Map<string, Promise<unknown>>();

/** Runs calls with the same key one at a time, in the order they came. */
export function oneAtATime<T>(
  key: string,
  signal: AbortSignal | undefined,
  run: () => Promise<T>,
): Promise<T> {
  const before = queues.get(key) ?? Promise.resolve();
  const current = before.then(() => {
    signal?.throwIfAborted();

    return run();
  });

  const settled = current.catch(() => undefined);

  queues.set(key, settled);

  void settled.then(() => {
    if (queues.get(key) === settled) queues.delete(key);
  });

  return current;
}
