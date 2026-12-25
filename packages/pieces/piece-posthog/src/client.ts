export function createPosthogClient({ personalApiKey }: { personalApiKey: string }) {
  return {
    personalApiKey,
    async post(path: string, body: Record<string, unknown>): Promise<unknown> {
      const response = await fetch(`https://app.posthog.com${path}`, {
        method: 'POST',
        redirect: 'error',
        headers: { Authorization: `Bearer ${personalApiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const text = await response.text();
      let result: unknown = null;

      if (text) {
        try {
          result = JSON.parse(text);
        } catch {
          result = text;
        }
      }

      if (!response.ok) {
        const detail =
          result && typeof result === 'object' && 'detail' in result ? result.detail : result;

        throw new Error(
          `PostHog request failed (${response.status}): ${typeof detail === 'string' ? detail : response.statusText}`,
        );
      }

      return result;
    },
    authorize(headers: Headers) {
      headers.set('authorization', `Bearer ${personalApiKey}`);
    },
  };
}

export type PosthogClient = ReturnType<typeof createPosthogClient>;
