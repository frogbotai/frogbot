import { z } from 'zod';

import type { AnyTool, ToolCtx, ToolSummaryCall } from '../tools/types.js';
import { skillResourcesError } from './config/sanitize.js';
import type { SkillConfig, SkillContent, SkillCtx, SkillResource } from './types.js';

function resolveContent(content: SkillContent, ctx: ToolCtx) {
  if (typeof content === 'string') return content;
  const skillCtx: SkillCtx = { req: ctx.req };

  return content(skillCtx);
}

async function resolveResources(
  skill: SkillConfig,
  ctx: ToolCtx,
): Promise<readonly SkillResource[]> {
  if (typeof skill.resources !== 'function') return skill.resources ?? [];

  const resources = await skill.resources({ req: ctx.req });
  const error = skillResourcesError(skill.slug, resources);
  if (error) throw new Error(`[frogbot] ${error}`);

  return resources;
}

const SKILL_CARD = '@frogbotai/ui/chat#SkillToolRender';

function available(values: readonly string[]) {
  return values.length > 0 ? values.join(', ') : 'none';
}

/**
 * The skills a call can use, looked up for each call so a run can add its own. `skill` is the id a call names, so a
 * lookup can skip work the other skills need.
 */
export type SkillLookup = (
  ctx: ToolCtx,
  skill?: string,
) => readonly SkillConfig[] | Promise<readonly SkillConfig[]>;

async function find(lookup: SkillLookup, skill: string, ctx: ToolCtx): Promise<SkillConfig> {
  const skills = await lookup(ctx, skill);
  const match = skills.find(({ slug }) => slug === skill);

  if (!match) {
    throw new Error(
      `Skill '${skill}' not found. Available skills: ${available(skills.map(({ slug }) => slug))}.`,
    );
  }

  return match;
}

/** `list_skills`, `load_skill` and `load_skill_resource`, whose input schemas are the same whatever `lookup` finds. */
export function buildSkillTools(lookup: SkillLookup): AnyTool[] {
  return [
    {
      slug: 'list_skills',
      label: { en: 'List skills' },
      summary: { en: 'listed the skills' },
      description: 'List available skills and their resources',
      inputSchema: z.object({}),
      execute: async (_input, ctx) => {
        const lines = await Promise.all(
          (await lookup(ctx)).map(async (skill) => {
            const description = skill.description ? `: ${skill.description}` : '';
            const resources = (await resolveResources(skill, ctx)).map(
              (resource) =>
                `  - ${resource.path}${resource.description ? `: ${resource.description}` : ''}`,
            );

            return [`- ${skill.slug}${description}`, ...resources].join('\n');
          }),
        );

        return lines.length === 0 ? 'No skills are available.' : lines.join('\n');
      },
    },
    {
      component: SKILL_CARD,
      slug: 'load_skill',
      label: { en: 'Load skill' },
      description: 'Load the instructions for an available skill',
      inputSchema: z.object({ skill: z.string() }),
      summary: ({ calls }: { calls: ToolSummaryCall<{ skill: string }>[] }) =>
        calls.length === 1
          ? `loaded the '${calls[0].input.skill}' skill`
          : `loaded ${calls.length} skills`,
      execute: async ({ skill }, ctx) =>
        resolveContent((await find(lookup, skill, ctx)).instructions, ctx),
    },
    {
      component: SKILL_CARD,
      slug: 'load_skill_resource',
      label: { en: 'Load skill resource' },
      description: 'Load a resource from an available skill',
      inputSchema: z.object({ skill: z.string(), path: z.string() }),
      summary: ({ calls }: { calls: ToolSummaryCall<{ skill: string; path: string }>[] }) =>
        calls.length === 1
          ? `read '${calls[0].input.path}' from the '${calls[0].input.skill}' skill`
          : `read ${calls.length} skill resources`,
      execute: async ({ skill, path }, ctx) => {
        const match = await find(lookup, skill, ctx);
        const resources = await resolveResources(match, ctx);
        const resource = resources.find((entry) => entry.path === path);
        if (!resource) {
          throw new Error(
            `Resource '${path}' not found in skill '${skill}'. Available resources: ${available(resources.map(({ path: value }) => value))}.`,
          );
        }

        return resolveContent(resource.content, ctx);
      },
    },
  ];
}
