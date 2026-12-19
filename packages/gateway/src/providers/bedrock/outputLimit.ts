import type { ModelContext } from '../catalog.js';

const ESTIMATE_ERROR = 0.15;
const OUTPUT_TOKEN_MIN = 1_024;
const ANSWER_TOKEN_MIN = 4_096;

const IMAGE_TOKENS = 1_600;
const FILE_BYTES_PER_TOKEN = 32;
const TEXT_BYTES_PER_TOKEN = 3;
const TEXT_TYPE =
  /^text(?:\/|$)|^application\/(?:json|xml|x-yaml|yaml|javascript|x-ndjson)|\+(?:json|xml)$/;

function fileTokens(value: unknown, mediaType: unknown): number {
  const data =
    value && typeof value === 'object' && !(value instanceof Uint8Array) && 'data' in value
      ? value.data
      : value;

  const type = typeof mediaType === 'string' ? mediaType.toLowerCase() : '';
  if (type.startsWith('image/')) return IMAGE_TOKENS;

  const text =
    data && typeof data === 'object' && 'text' in data && typeof data.text === 'string'
      ? data.text
      : undefined;

  if (text !== undefined) return estimatePromptTokens(text);

  const bytes =
    data instanceof Uint8Array
      ? data.length
      : typeof data === 'string'
        ? Math.floor((data.length * 3) / 4)
        : 0;

  if (TEXT_TYPE.test(type)) return Math.ceil(bytes / TEXT_BYTES_PER_TOKEN);

  return Math.max(IMAGE_TOKENS, Math.ceil(bytes / FILE_BYTES_PER_TOKEN));
}

/**
 * Estimates prompt tokens: about 4 characters per token for ASCII text, one per character for
 * other scripts, which pack more tokens per character, and a per-file cost for images and documents
 * in place of their inline data.
 */
export function estimatePromptTokens(prompt: unknown): number {
  let files = 0;
  const json = JSON.stringify(prompt, function (this: unknown, key, value: unknown) {
    const holder = this as { type?: unknown; mediaType?: unknown; media_type?: unknown } | null;

    if (key === 'image' && holder?.type === 'image') {
      files += IMAGE_TOKENS;

      return undefined;
    }

    if (key === 'data' && (holder?.type === 'file' || holder?.type === 'base64')) {
      files += fileTokens(value, holder.mediaType ?? holder.media_type);

      return undefined;
    }

    return value instanceof Uint8Array ? undefined : value;
  });

  const text = json ?? '';
  const other = text.replace(/[ -~\s]/g, '').length;

  return Math.ceil((text.length - other) / 4) + other + files;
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
