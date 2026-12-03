import { estimateTokensOfLength } from '../chat/compaction/estimate.js';
import { memoryLine } from './line.js';
import type { Memory } from './types.js';

/** The tokens a scope's pinned memories may hold, at save time and in the prompt. */
export const PINNED_TOKEN_BUDGET = 2_000;

type PinnedLine = Pick<Memory, 'id' | 'key' | 'scope' | 'text'>;

/**
 * Keeps a scope's pinned memories, in the order given, while its prompt section (the `### scope`
 * heading and each rendered line) fits the budget. Saving and the prompt both count this way.
 */
export function pinnedWithinBudget<T extends PinnedLine>(
  scope: string,
  memories: readonly T[],
): T[] {
  let length = `### ${scope}`.length;
  const kept: T[] = [];

  for (const memory of memories) {
    length += 1 + memoryLine(memory).length;

    if (estimateTokensOfLength(length) > PINNED_TOKEN_BUDGET) break;

    kept.push(memory);
  }

  return kept;
}

/** The tokens a scope's pinned section takes in the prompt. */
export function pinnedTokens(scope: string, memories: readonly PinnedLine[]): number {
  return estimateTokensOfLength(
    memories.reduce((sum, memory) => sum + 1 + memoryLine(memory).length, `### ${scope}`.length),
  );
}
