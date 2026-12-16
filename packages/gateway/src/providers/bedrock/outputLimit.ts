import type { ModelContext } from '../catalog.js';

const ESTIMATE_ERROR = 0.15;
const OUTPUT_TOKEN_MIN = 1_024;
const ANSWER_TOKEN_MIN = 4_096;

/** Estimates prompt tokens from its JSON length, skipping inline base64 data. */
export function estimatePromptTokens(prompt: unknown): number {
  const json = JSON.stringify(prompt, function (this: unknown, key, value: unknown) {
    const holder = this as { type?: unknown } | null;

    if (key === 'data' && (holder?.type === 'base64' || holder?.type === 'file')) return undefined;

    return value instanceof Uint8Array ? undefined : value;
  });

  return Math.ceil((json?.length ?? 0) / 4);
}

/**
 * The default output limit: the model's own limit, fitted to the room the prompt leaves in the
 * context window, never below 1,024. With a thinking budget, which Bedrock adds on top, the limit
 * leaves room for it; `undefined` when that would leave the answer less than it gets today.
 */
export function bedrockOutputLimit({
  context,
  promptTokens,
  thinkingBudget = 0,
}: {
  context: ModelContext;
  promptTokens: number;
  thinkingBudget?: number;
}): number | undefined {
  const room = context.input - Math.ceil(promptTokens * (1 + ESTIMATE_ERROR));
  const limit = Math.min(context.output, Math.max(OUTPUT_TOKEN_MIN, room));

  if (thinkingBudget <= 0) return limit;

  const answer = limit - thinkingBudget;

  return answer >= ANSWER_TOKEN_MIN ? answer : undefined;
}
