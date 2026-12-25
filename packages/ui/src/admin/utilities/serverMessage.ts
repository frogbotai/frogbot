/** What the server said went wrong, from a failed response's body. */
export function serverMessage(body: unknown): string | undefined {
  const { errors, message } = (body ?? {}) as {
    errors?: { message?: string }[];
    message?: string;
  };

  return errors?.[0]?.message ?? message;
}
