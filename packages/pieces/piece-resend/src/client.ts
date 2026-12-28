export type ResendRequestOptions = {
  body?: unknown;
  headers?: Record<string, string>;
  method?: string;
  path: string;
  query?: Record<string, unknown>;
  response?: boolean;
};

export const createResendClient = ({ apiKey }: { apiKey: string }) => ({
  authorize(headers: Headers) {
    headers.set('authorization', `Bearer ${apiKey}`);
  },
  async request({
    body,
    headers,
    method = 'GET',
    path,
    query,
    response: includeResponse,
  }: ResendRequestOptions) {
    const url = new URL(`https://api.resend.com${path}`);

    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }

    const response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(30_000),
    });

    const result: unknown = await response.json().catch(() => null);

    if (!response.ok) {
      const message =
        result && typeof result === 'object' && 'message' in result
          ? result.message
          : response.statusText;

      throw new Error(`Resend request failed (${response.status}): ${String(message)}`);
    }

    return includeResponse
      ? {
          status: response.status,
          headers: Object.fromEntries(response.headers.entries()),
          body: result,
        }
      : result;
  },
});

export type ResendClient = ReturnType<typeof createResendClient>;
