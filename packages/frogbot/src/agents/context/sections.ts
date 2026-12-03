import { pinnedMemoryPrompt } from '../../memory/prompt.js';
import type { MemoryRunSource } from '../../memory/run-context.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { SanitizedAgentConfig } from '../types.js';

/** The system prompt's parts by key, in prompt order: the agent's instructions, its skills, then memory. */
export type PromptSections = Record<string, string>;

const ORDER = ['agent', 'skills', 'memory'];

/** The agent's instructions, its skill lines and, for a `memory: true` agent, the Memory section. */
export async function promptSections({
  config,
  req,
  memory,
}: {
  config: Pick<SanitizedAgentConfig, 'slug' | 'instructions' | 'skillLines'>;
  req: FrogBotRequest;
  memory?: { source: MemoryRunSource; section?: string };
}): Promise<PromptSections> {
  const { slug, instructions, skillLines = [] } = config;
  const text = typeof instructions === 'function' ? await instructions({ req }) : instructions;

  if (typeof text !== 'string') {
    throw new Error(`[frogbot] Agent '${slug}' instructions returned a non-string value.`);
  }

  if (!text.trim()) {
    throw new Error(`[frogbot] Agent '${slug}' instructions returned an empty string.`);
  }

  return {
    agent: text,
    ...(skillLines.length === 0 ? {} : { skills: skillLines.join('\n') }),
    ...(memory ? { memory: memory.section ?? (await pinnedMemoryPrompt(memory.source)) } : {}),
  };
}

function ordered(sections: PromptSections): string[] {
  return [
    ...ORDER.filter((key) => key in sections),
    ...Object.keys(sections).filter((key) => !ORDER.includes(key)),
  ];
}

/** The system prompt the sections make. */
export function renderSections(sections: PromptSections): string {
  return ordered(sections)
    .map((key) => sections[key])
    .join('\n\n');
}

/** The sections whose text differs from `from`. A removed section maps to an empty string. */
export function changedSections(from: PromptSections, to: PromptSections): PromptSections {
  const keys = ordered({ ...from, ...to });

  return Object.fromEntries(
    keys.flatMap((key) => ((from[key] ?? '') === (to[key] ?? '') ? [] : [[key, to[key] ?? '']])),
  );
}

/** A user-role notice that replaces the named sections of the system prompt, since the system prompt stays frozen. */
export function noticeText(changed: PromptSections): string {
  return [
    '<instructions-updated>',
    'Parts of your instructions changed during this chat. Each section below replaces the part of your instructions it names.',
    ...ordered(changed).map(
      (key) => `<section name="${key}">\n${changed[key] || '(removed)'}\n</section>`,
    ),
    '</instructions-updated>',
  ].join('\n');
}
