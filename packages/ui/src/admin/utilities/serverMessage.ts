import { text } from '../../lib/text.js';

/** What the server said went wrong, from a failed response's body. */
export function serverMessage(body: unknown): string | undefined {
  const { errors, message } = (body ?? {}) as {
    errors?: { message?: unknown }[];
    message?: unknown;
  };

  return text(errors?.[0]?.message) ?? text(message);
}
