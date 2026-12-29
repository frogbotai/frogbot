import { setTimeout as delay } from 'node:timers/promises';

import type { StartedCall, ToolStartSink } from '../../agents/tools.js';
import { frogbotError } from '../../errors/catalog.js';
import type { FrogBotRequest } from '../../types/request.js';
import { saveStartedCalls } from './state.js';
import type { TurnClaim } from './types.js';

const SAVE_ATTEMPTS = 4;
const SAVE_RETRY_MS = 100;

/**
 * Records on the turn's row each tool call that is about to run, so a resume never takes a call
 * that may have run for one that didn't. A call whose start can't be saved doesn't run.
 */
export function recordStartedCalls({ req, claim }: { req: FrogBotRequest; claim: TurnClaim }): {
  start: ToolStartSink;
  stepSaved: () => void;
} {
  let calls: StartedCall[] = [];
  let saving: Promise<unknown> = Promise.resolve();

  const save = async () => {
    for (let attempt = 1; ; attempt++) {
      try {
        if (await saveStartedCalls({ req, claim, calls })) return;
      } catch (error) {
        if (attempt < SAVE_ATTEMPTS) {
          await delay(SAVE_RETRY_MS * attempt);

          continue;
        }

        throw new Error("The tool didn't run, because the server couldn't save that it started.", {
          cause: error,
        });
      }

      throw frogbotError('turn.in-progress', 'Another runner took the turn.');
    }
  };

  return {
    start: (call) => {
      calls = [...calls, call];

      const saved = saving.then(save);

      saving = saved.catch(() => undefined);

      return saved;
    },
    stepSaved: () => {
      calls = [];
    },
  };
}
