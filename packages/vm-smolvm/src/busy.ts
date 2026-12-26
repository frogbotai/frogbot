import { setTimeout as wait } from 'node:timers/promises';

import { frogbotError } from 'frogbot';

import { isSmolvmError } from './http.js';

const RETRY_MS = 500;
const GIVE_UP_MS = 30_000;

const BUSY = [
  /another launch still owns this/,
  /another process is already starting or running this VM/,
  /the previous run of this machine was stopped, but/,
  /; retry (start|with current state)$/,
  /the recorded machine process is still present/,
  /an executing startup was not included in the environment review/,
  /(startup is still pending|(creation|preparation) is still in progress)/,
  /stop the admitted startup process/,
];

function isBusy(error: unknown): boolean {
  return isSmolvmError(error) && BUSY.some((message) => message.test(error.message));
}

/**
 * Runs `request`, and again every half second while smolvm refuses it because the machine's last process is still
 * shutting down, or another start is under way. smolvm refuses before it changes anything, so repeating is safe. After
 * 30 seconds it throws `vm.busy`.
 */
export async function whenFree<T>(request: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const giveUp = Date.now() + GIVE_UP_MS;

  for (;;) {
    try {
      return await request();
    } catch (cause) {
      if (!isBusy(cause)) throw cause;
      if (Date.now() >= giveUp) throw frogbotError('vm.busy', { cause });
    }

    await wait(RETRY_MS, undefined, signal ? { signal } : {});
  }
}
