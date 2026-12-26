import type { FrogBotError } from './FrogBotError.js';

/**
 * Whether a value is a `FrogBotError`, optionally with one code. Checks the shape, so an error
 * from another installed copy of `frogbot` matches too.
 */
export function isFrogBotError<TCode extends string = string>(
  error: unknown,
  code?: TCode,
): error is FrogBotError<TCode> {
  if (!(error instanceof Error) || error.name !== 'FrogBotError') return false;

  const candidate = error as Partial<FrogBotError>;

  if (typeof candidate.code !== 'string' || typeof candidate.status !== 'number') return false;

  return code === undefined || candidate.code === code;
}
