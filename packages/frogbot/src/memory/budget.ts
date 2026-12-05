import { estimateTokensOfLength } from '../chat/compaction/estimate.js';
import { memoryLine } from './line.js';
import type { Memory } from './types.js';

/** The tokens a scope's pinned memories may hold, at save time and in the prompt. */
export const PINNED_TOKEN_BUDGET = 2_000;

type PinnedLine = Pick<Memory, 'id' | 'key' | 'scope' | 'text'>;

const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;

function weightedLength(text: string): number {
  return text.length + 3 * (text.match(WIDE)?.length ?? 0);
}

/** A scope's pinned heading with its budget meter, such as `### me (about 840 of 2000 tokens pinned)`. */
export function pinnedHeading(scope: string, tokens: number): string {
  return `### ${scope} (about ${tokens} of ${PINNED_TOKEN_BUDGET} tokens pinned)`;
}

const HEADING = new RegExp(`^### .+ \\(about \\d+ of ${PINNED_TOKEN_BUDGET} tokens pinned\\)$`);

/** Whether a prompt line is a pinned heading from `pinnedHeading`. */
export function isPinnedHeading(line: string): boolean {
  return HEADING.test(line);
}

function headingLength(scope: string): number {
  return weightedLength(pinnedHeading(scope, PINNED_TOKEN_BUDGET));
}

/**
 * Keeps a scope's pinned memories, in the order given, while its prompt section (the heading and
 * each rendered line) fits the budget. Saving and the prompt both count this way.
 */
export function pinnedWithinBudget<T extends PinnedLine>(
  scope: string,
  memories: readonly T[],
): T[] {
  let length = headingLength(scope);
  const kept: T[] = [];

  for (const memory of memories) {
    length += 1 + weightedLength(memoryLine(memory));

    if (estimateTokensOfLength(length) > PINNED_TOKEN_BUDGET) break;

    kept.push(memory);
  }

  return kept;
}

/** The tokens a scope's pinned section takes in the prompt. */
export function pinnedTokens(scope: string, memories: readonly PinnedLine[]): number {
  return estimateTokensOfLength(
    memories.reduce(
      (sum, memory) => sum + 1 + weightedLength(memoryLine(memory)),
      headingLength(scope),
    ),
  );
}
