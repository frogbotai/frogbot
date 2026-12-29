import { getToolName } from 'ai';

import type { ToolPartValue } from './tool-registry.js';

/** A command can return a result even when the process failed. */
export function commandFailure(part: ToolPartValue): string | undefined {
  if (part.state !== 'output-available' || getToolName(part) !== 'bash') return undefined;

  const output = part.output;

  if (!output || typeof output !== 'object' || 'shellId' in output) return undefined;
  if ('timeout' in output && output.timeout === true) return 'timed out';
  if ('signal' in output && typeof output.signal === 'string') return `killed (${output.signal})`;
  if ('exit' in output && typeof output.exit === 'number' && output.exit !== 0) {
    return `exit ${output.exit}`;
  }

  return undefined;
}
