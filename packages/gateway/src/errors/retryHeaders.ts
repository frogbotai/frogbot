/** Retryable HTTP statuses per the gateway's policy. */
export function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

/** Retry-hint headers for a response. `upstreamHeaders` has lowercase names. */
export function buildRetryHeaders(args: {
  status: number;
  upstreamHeaders?: Record<string, string>;
}): Record<string, string> {
  const out: Record<string, string> = {};
  const retryable = isRetryableStatus(args.status);
  out['x-should-retry'] = retryable ? 'true' : 'false';

  const upstreamRetryAfter = args.upstreamHeaders?.['retry-after'];
  const upstreamRetryAfterMs = args.upstreamHeaders?.['retry-after-ms'];

  if (upstreamRetryAfter) {
    out['retry-after'] = upstreamRetryAfter;
    const asSeconds = Number(upstreamRetryAfter);
    if (Number.isFinite(asSeconds) && asSeconds >= 0 && !upstreamRetryAfterMs) {
      out['retry-after-ms'] = String(Math.round(asSeconds * 1000));
    }
  }

  if (upstreamRetryAfterMs) {
    out['retry-after-ms'] = upstreamRetryAfterMs;
    if (!out['retry-after']) {
      const asMs = Number(upstreamRetryAfterMs);
      if (Number.isFinite(asMs) && asMs >= 0) {
        out['retry-after'] = String(Math.max(1, Math.round(asMs / 1000)));
      }
    }
  }

  if (retryable && !out['retry-after']) {
    const seconds = args.status === 429 ? 30 : 5;
    out['retry-after'] = String(seconds);
    out['retry-after-ms'] = String(seconds * 1000);
  }

  return out;
}
