/**
 * Normalizes a tool name to comply with OpenAI's function name constraints:
 * - Only [a-zA-Z0-9_\-.] allowed
 * - Max 128 characters
 */
export function normalizeToolName(name: string): string {
  return name.replace(/[^\w.-]/g, '_').slice(0, 128);
}
