import { z } from 'zod';

import type { DocID } from '../../collections/config/types.js';
import type { Tool, ToolSource } from '../../tools/types.js';
import { runConsult } from './run.js';

export const ASK_AGENT_SLUG = 'ask_agent';

/** What `ask_agent` returns: the asked agent's final answer, or why there is none. */
export type AskAgentResult =
  { answer: string; sources: ToolSource[]; chatId: DocID } | { error: string; chatId?: DocID };

export type AskAgentInput = {
  agent: string;
  message: string;
  context?: string;
  chatId?: DocID;
};

/** One line per agent `ask_agent` may consult, as the tool's description lists them. */
export type AskTarget = { slug: string; name?: string; description?: string };

export function askAgentTool({
  targets,
}: {
  targets: readonly [AskTarget, ...AskTarget[]];
}): Tool<z.ZodType<AskAgentInput>, AskAgentResult> {
  const slugs = targets.map(({ slug }) => slug) as [string, ...string[]];
  const lines = targets.map(
    ({ slug, name, description }) =>
      `- ${slug}${name && name !== slug ? ` (${name})` : ''}${description ? `: ${description}` : ''}`,
  );

  return {
    slug: ASK_AGENT_SLUG,
    label: 'Ask an agent',
    description: [
      'Ask another agent and wait for its answer. It answers once, in its own chat, and sees only `message` and `context`, never this conversation.',
      "Put the person's words in `message` exactly as they wrote them, never paraphrased or summarized. Add anything else the agent needs to `context`.",
      'Pass the `chatId` of an earlier answer to ask that agent a follow-up in the same consult. Ask several agents at once with parallel calls.',
      'Agents you can ask:',
      ...lines,
    ].join('\n'),
    inputSchema: z.object({
      agent: z.enum(slugs).describe('The agent to ask.'),
      message: z.string().min(1).describe("The person's words, exactly as written."),
      context: z.string().optional().describe('Anything else the agent needs to answer.'),
      chatId: z
        .union([z.string(), z.number()])
        .optional()
        .describe('The `chatId` an earlier `ask_agent` answer returned, to continue that consult.'),
    }),
    annotations: { readOnlyHint: false, openWorldHint: false },
    execute: runConsult,
    sources: (result) => ('sources' in result ? result.sources : []),
  };
}
