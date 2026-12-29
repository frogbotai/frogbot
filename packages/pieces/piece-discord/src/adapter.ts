import { DiscordAdapter } from '@chat-adapter/discord';
import { z } from 'zod';

const maxRetries = 3;
const maxWaitSeconds = 120;

const rateLimitError = z.object({
  originalError: z.object({ status: z.literal(429), message: z.string() }),
});

const rateLimitBody = z.object({ retry_after: z.number().nonnegative().max(maxWaitSeconds) });

/** Waits as long as Discord asks when it refuses a message or an edit, then sends it again. */
export class DiscordChannelAdapter extends DiscordAdapter {
  override postMessage(
    ...args: Parameters<DiscordAdapter['postMessage']>
  ): ReturnType<DiscordAdapter['postMessage']> {
    return withRetry(() => super.postMessage(...args));
  }

  override editMessage(
    ...args: Parameters<DiscordAdapter['editMessage']>
  ): ReturnType<DiscordAdapter['editMessage']> {
    return withRetry(() => super.editMessage(...args));
  }
}

async function withRetry<T>(send: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await send();
    } catch (error) {
      const seconds = retryAfter(error);

      if (seconds === undefined || attempt === maxRetries) throw error;

      await new Promise((resolve) => setTimeout(resolve, Math.ceil(seconds * 1000)));
    }
  }
}

function retryAfter(error: unknown): number | undefined {
  const limited = rateLimitError.safeParse(error);

  if (!limited.success) return undefined;

  try {
    return rateLimitBody.safeParse(JSON.parse(limited.data.originalError.message)).data
      ?.retry_after;
  } catch {
    return undefined;
  }
}
