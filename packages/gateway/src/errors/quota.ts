import type { APICallError } from '@ai-sdk/provider';

/** Whether OpenAI refused the call because the account has no credit left. */
export function isInsufficientQuota(error: APICallError): boolean {
  const detail = (error.data as { error?: { code?: unknown; type?: unknown } } | undefined)?.error;

  return detail?.code === 'insufficient_quota' || detail?.type === 'insufficient_quota';
}
