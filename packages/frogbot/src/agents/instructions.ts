import { artifactInstructions } from '../artifacts/instructions.js';
import type { FrogBotRequest } from '../types/request.js';
import type { SanitizedAgentConfig } from './types.js';

export async function resolveAgentInstructions(
  config: Pick<SanitizedAgentConfig, 'slug' | 'instructions' | 'skillLines' | 'artifacts'>,
  req: FrogBotRequest,
): Promise<string> {
  const { slug, instructions, skillLines = [], artifacts = [] } = config;
  const text = typeof instructions === 'function' ? await instructions({ req }) : instructions;

  if (typeof text !== 'string') {
    throw new Error(`[frogbot] Agent '${slug}' instructions returned a non-string value.`);
  }

  if (!text.trim()) {
    throw new Error(`[frogbot] Agent '${slug}' instructions returned an empty string.`);
  }

  const sections = [
    text,
    ...(skillLines.length === 0 ? [] : [skillLines.join('\n')]),
    ...(artifacts.length === 0 ? [] : [await artifactInstructions({ kinds: artifacts, req })]),
  ];

  return sections.join('\n\n');
}
