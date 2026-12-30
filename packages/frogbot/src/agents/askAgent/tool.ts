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

const NO_DESCRIPTION = 'No description. Ask it only when the person names it.';

export function askAgentTool({
  targets,
}: {
  targets: readonly [AskTarget, ...AskTarget[]];
}): Tool<z.ZodType<AskAgentInput>, AskAgentResult> {
  const lines = targets.map(
    ({ slug, name, description }) =>
      `- ${slug}${name && name !== slug ? ` (${name})` : ''}: ${description?.trim() || NO_DESCRIPTION}`,
  );

  return {
    slug: ASK_AGENT_SLUG,
    label: 'Ask an agent',
    summary: ({ calls }) => {
      const replies: (AskTarget | undefined)[] = [];
      let failed = 0;

      for (const { input, output } of calls) {
        if (!output || typeof output !== 'object') continue;

        if ('error' in output) {
          failed++;
        } else if (typeof output.answer === 'string' && output.answer.trim()) {
          replies.push(targets.find(({ slug }) => slug === input?.agent));
        }
      }

      if (failed === calls.length) {
        return failed === 1 ? 'received no reply' : `received no replies to ${failed} requests`;
      }

      const missing = calls.length - replies.length - failed;
      const agents = new Set(replies);
      const name = replies[0]?.name?.trim();
      let from = '';

      if (agents.size === 1 && name && name.length <= 80) from = ` from ${name}`;
      if (agents.size > 1 && !agents.has(undefined)) from = ` from ${agents.size} agents`;

      const count = replies.length === 1 ? 'a reply' : `${replies.length} replies`;

      return [
        replies.length && `received ${count}${from}`,
        failed && `${failed} failed`,
        missing && `${missing} result${missing === 1 ? '' : 's'} unconfirmed`,
      ]
        .filter(Boolean)
        .join(', ');
    },
    description: [
      "Ask another agent and wait for its answer. Use it when the question falls in a listed agent's area, or the person names one; answer yourself when you can.",
      'The agent answers once, in its own chat, and sees only `message` and `context`, never this conversation, so put everything it needs in them.',
      "Put the person's words in `message` exactly as they wrote them, never paraphrased or summarized. Add anything else the agent needs to `context`.",
      'The answer comes back to you, not the person: use it in your reply. Its sources show under your answer.',
      'To ask the same agent a follow-up on the same topic, pass the `chatId` its earlier answer returned. Leave `chatId` out to start a fresh consult on a new topic.',
      'When questions for different agents are independent, ask them at once with parallel calls.',
      'A result with `error` means the agent did not answer: never present it as an answer. Change the request before asking again, or tell the person what you could not find out. Retry an `error` that says to wait only after another ask returns.',
      'Agents you can ask:',
      ...lines,
    ].join('\n'),
    inputSchema: z.object({
      agent: z
        .string()
        .describe('The slug of the agent to ask, exactly as the list above shows it.'),
      message: z.string().min(1).describe("The person's words, exactly as written."),
      context: z.string().optional().describe('Anything else the agent needs to answer.'),
      chatId: z
        .union([z.string(), z.number()])
        .optional()
        .describe(
          'The `chatId` an earlier `ask_agent` result returned, to ask that agent a follow-up in the same consult. Omit it for a new topic.',
        ),
    }),
    annotations: { readOnlyHint: false, openWorldHint: false },
    execute: runConsult,
    sources: (result) => ('sources' in result ? result.sources : []),
  };
}
