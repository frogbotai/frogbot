import type { FrogBotError } from '../../errors/FrogBotError.js';
import { isFrogBotError } from '../../errors/isFrogBotError.js';

/** Whether `error` is a failed OAuth step: an `oauth.*` code. */
export function isOAuthError(error: unknown): error is FrogBotError {
  return isFrogBotError(error) && error.code.startsWith('oauth.');
}
