import type { SkillConfig } from '../../skills/types.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { TurnContext } from '../context/store.js';
import { REPO_TEXT_RULE, repoTag } from './fence.js';
import { instructionsIn, logSkipped, type RepoFile } from './files.js';
import { offeredSkills, repoSkills } from './skills.js';
import { runningChatVM } from './vm.js';

/** The root instructions and the listed skills, fenced, or `undefined` when there are neither. */
export function formatRepoBlock({
  root,
  skills,
  tag = repoTag(),
}: {
  root?: RepoFile;
  skills: readonly Pick<SkillConfig, 'slug' | 'description'>[];
  tag?: string;
}): string | undefined {
  const listed = skills.filter(({ description }) => description);

  if (!root && listed.length === 0) return undefined;

  return [
    `<${tag}>`,
    REPO_TEXT_RULE,
    ...(root ? ['', `# ${root.path}`, '', root.text.trimEnd()] : []),
    ...(listed.length === 0
      ? []
      : [
          '',
          "# The repository's skills",
          '',
          'Load one with `load_skill` when the task matches it.',
          '',
          ...listed.map(({ slug, description }) => `- ${slug}: ${description}`),
        ]),
    `</${tag}>`,
  ].join('\n');
}

/**
 * The chat's repo context: its root `AGENTS.md`, else `CLAUDE.md`, and its skills, read from the files of the chat's
 * VM when it is running. `undefined` when there is no running VM or nothing to show; a failed read is logged, never thrown.
 */
export async function loadRepoContext({
  req,
  chatId,
  overrideAccess,
  appSkills,
}: {
  req: FrogBotRequest;
  chatId: number | string;
  overrideAccess: boolean;
  appSkills: readonly SkillConfig[];
}): Promise<TurnContext['repo']> {
  try {
    const target = await runningChatVM({ req, agent: { chatId }, overrideAccess });

    if (!target) return undefined;

    const [root, skills] = await Promise.all([instructionsIn(target, ''), repoSkills(target)]);
    const text = formatRepoBlock({
      ...(root ? { root } : {}),
      skills: offeredSkills(skills, appSkills),
    });

    return text === undefined ? undefined : { text };
  } catch (error) {
    logSkipped(req, 'instructions', error);

    return undefined;
  }
}
